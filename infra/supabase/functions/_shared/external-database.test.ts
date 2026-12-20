import {
  decryptConnectionString,
  encryptConnectionString,
  isPublicIp,
  postgresClientOptions,
  resolvePublicAddresses,
  testPostgresConnection,
} from './external-database.ts';
import { canReadExternalDatabaseConnections } from './external-database-runtime.ts';

const connectionUrl = 'postgresql://alice:very-secret@db.example.net:5432/app?sslmode=require';
const testKey = new Uint8Array(32).fill(7);

async function assertRejects(promise: Promise<unknown>, messageIncludes?: string): Promise<void> {
  let rejected = false;
  let message = '';
  try {
    await promise;
  } catch (error) {
    rejected = true;
    message = error instanceof Error ? error.message : String(error);
  }
  if (!rejected || (messageIncludes && !message.includes(messageIncludes))) {
    throw new Error(`expected a rejection${messageIncludes ? ` containing "${messageIncludes}"` : ''}`);
  }
}

Deno.test('only globally routable IP addresses are accepted', () => {
  for (const address of ['127.0.0.1', '10.0.0.4', '172.20.0.3', '192.168.1.2', '169.254.169.254', '::1', 'fd00::1', 'fe80::1']) {
    if (isPublicIp(address)) throw new Error(`private address was accepted: ${address}`);
  }
  for (const address of ['1.1.1.1', '2606:4700:4700::1111']) {
    if (!isPublicIp(address)) throw new Error(`public address was rejected: ${address}`);
  }
});

Deno.test('DNS answers with any private address are rejected before connecting', async () => {
  await assertRejects(
    resolvePublicAddresses('db.example.net', async (_hostname, type) => type === 'A' ? ['1.1.1.1', '10.0.0.4'] : []),
    'internal or reserved',
  );
});

Deno.test('the test connection pins DNS and requires verified TLS', async () => {
  let pinnedAddress = '';
  let pinnedHostname = '';
  await testPostgresConnection(connectionUrl, {
    resolver: async (_hostname, type) => type === 'A' ? ['1.1.1.1'] : [],
    connect: async (resolved) => { pinnedAddress = resolved.address; pinnedHostname = resolved.hostname; },
  });
  if (pinnedAddress !== '1.1.1.1' || pinnedHostname !== 'db.example.net') {
    throw new Error('the connection was not pinned to its validated DNS answer');
  }
  const options = postgresClientOptions({
    hostname: pinnedHostname,
    address: pinnedAddress,
    port: 5432,
    user: 'alice',
    password: 'very-secret',
    database: 'app',
  });
  if (options.ssl.rejectUnauthorized !== true || options.ssl.servername !== 'db.example.net') {
    throw new Error('PostgreSQL TLS did not verify the provider certificate against its hostname');
  }
});

Deno.test('driver failures are replaced with a message that contains no connection credentials', async () => {
  let message = '';
  try {
    await testPostgresConnection(connectionUrl, {
      resolver: async (_hostname, type) => type === 'A' ? ['1.1.1.1'] : [],
      connect: async () => { throw new Error(connectionUrl); },
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (!message || message.includes('very-secret') || message.includes('alice')) {
    throw new Error('the failure message exposed connection credentials');
  }
});

Deno.test('new secret keys are authorized through the FBNEX service-role table privilege', async () => {
  let requestUrl = '';
  let authorization: string | null = null;
  const allowed = await canReadExternalDatabaseConnections(
    'sb_secret_engine-key',
    'https://project.example/',
    async (input, init) => {
      requestUrl = String(input);
      authorization = new Headers(init?.headers).get('Authorization');
      return new Response('[]', { status: 200 });
    },
  );
  if (!allowed || authorization !== null || !requestUrl.endsWith('/external_database_connections?select=id&limit=0')) {
    throw new Error('the secret key was not checked using the service-only table permission');
  }
  const denied = await canReadExternalDatabaseConnections(
    'sb_publishable_client-key',
    'https://project.example',
    async () => new Response('forbidden', { status: 403 }),
  );
  if (denied) throw new Error('a non-service key was authorized');
});

Deno.test('connection strings are authenticated-encrypted and never stored as plaintext', async () => {
  const first = await encryptConnectionString(connectionUrl, testKey);
  const second = await encryptConnectionString(connectionUrl, testKey);
  if (first === second || first.includes('very-secret') || first.includes('db.example.net')) {
    throw new Error('encryption did not hide the connection string or use a fresh nonce');
  }
  if (await decryptConnectionString(first, testKey) !== connectionUrl) throw new Error('the encrypted value did not round-trip');
  await assertRejects(decryptConnectionString(first, new Uint8Array(32).fill(8)));
});
