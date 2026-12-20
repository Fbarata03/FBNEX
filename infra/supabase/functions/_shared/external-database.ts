import { Client } from 'npm:pg@8.16.3';
import ipaddr from 'npm:ipaddr.js@2.2.0';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const MAX_CONNECTION_URL_LENGTH = 4096;
const MAX_DNS_ADDRESSES = 4;

export class ExternalDatabaseError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ExternalDatabaseError';
  }
}

export interface ParsedPostgresUrl {
  hostname: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface PinnedPostgresAddress extends ParsedPostgresUrl {
  address: string;
}

export type DnsResolver = (hostname: string, recordType: 'A' | 'AAAA') => Promise<string[]>;
export type PostgresConnector = (target: PinnedPostgresAddress) => Promise<void>;

function decodeUrlPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new ExternalDatabaseError('Use a valid PostgreSQL connection URL.', 400);
  }
}

export function parsePostgresUrl(value: unknown): ParsedPostgresUrl {
  if (typeof value !== 'string' || value.length > MAX_CONNECTION_URL_LENGTH) {
    throw new ExternalDatabaseError('The connection URL is too long or invalid.', 400);
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ExternalDatabaseError('Use a valid PostgreSQL connection URL.', 400);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hash) {
    throw new ExternalDatabaseError('Use a valid PostgreSQL connection URL.', 400);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  const user = decodeUrlPart(url.username);
  const password = decodeUrlPart(url.password);
  const database = url.pathname.length > 1 ? decodeUrlPart(url.pathname.slice(1)) : user;
  const port = Number(url.port || 5432);
  if (!hostname || !user || !password || !database || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ExternalDatabaseError('Use a valid PostgreSQL connection URL with a username and password.', 400);
  }

  return { hostname, port, user, password, database };
}

export function isPublicIp(address: string): boolean {
  try {
    return ipaddr.isValid(address) && ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}

function isAllowedHostname(hostname: string): boolean {
  if (ipaddr.isValid(hostname)) return isPublicIp(hostname);
  if (hostname.length > 253 || !hostname.includes('.')) return false;
  if (['localhost', '.localhost', '.local', '.internal', '.test', '.invalid', '.example'].some((suffix) =>
    hostname === suffix || hostname.endsWith(suffix)
  )) return false;
  return hostname.split('.').every((label) =>
    label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  );
}

const systemResolver: DnsResolver = (hostname, recordType) => Deno.resolveDns(hostname, recordType);

export async function resolvePublicAddresses(hostname: string, resolver: DnsResolver = systemResolver): Promise<string[]> {
  if (!isAllowedHostname(hostname)) {
    throw new ExternalDatabaseError('This database address is internal or reserved and is not allowed.', 400);
  }
  if (ipaddr.isValid(hostname)) return [hostname];

  const answers = await Promise.all(
    (['A', 'AAAA'] as const).map(async (recordType) => {
      try {
        return await resolver(hostname, recordType);
      } catch {
        return [];
      }
    }),
  );
  const addresses = [...new Set(answers.flat())];
  if (!addresses.length) {
    throw new ExternalDatabaseError('Could not resolve a public address for this database host.', 400);
  }
  if (addresses.some((address) => !isPublicIp(address))) {
    throw new ExternalDatabaseError('This database address is internal or reserved and is not allowed.', 400);
  }
  return addresses.slice(0, MAX_DNS_ADDRESSES);
}

export function postgresClientOptions(target: PinnedPostgresAddress) {
  return {
    host: target.address,
    port: target.port,
    user: target.user,
    password: target.password,
    database: target.database,
    ssl: { servername: target.hostname, rejectUnauthorized: true },
    connectionTimeoutMillis: 4000,
    query_timeout: 4000,
    statement_timeout: 4000,
  };
}

async function connectAndQuery(target: PinnedPostgresAddress): Promise<void> {
  const client = new Client(postgresClientOptions(target));
  await client.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    await client.end();
  }
}

export async function testPostgresConnection(
  value: unknown,
  { resolver = systemResolver, connect = connectAndQuery }: { resolver?: DnsResolver; connect?: PostgresConnector } = {},
): Promise<void> {
  const parsed = parsePostgresUrl(value);
  const addresses = await resolvePublicAddresses(parsed.hostname, resolver);
  for (const address of addresses) {
    try {
      await connect({ ...parsed, address });
      return;
    } catch {
      // Do not surface driver errors: they can contain credentials or server-supplied text.
    }
  }
  throw new ExternalDatabaseError('The PostgreSQL connection failed. Check the URL, credentials, TLS support and provider availability.', 400);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function importEncryptionKey(rawKey: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  if (rawKey.byteLength !== 32) throw new ExternalDatabaseError('External database encryption is not configured. Contact FBNEX support.', 503);
  return crypto.subtle.importKey('raw', toArrayBuffer(rawKey), { name: 'AES-GCM' }, false, usage);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function encryptionKeyFromBase64(value: string | undefined): Uint8Array {
  if (!value) {
    throw new ExternalDatabaseError('External database encryption is not configured. Contact FBNEX support.', 503);
  }
  try {
    const key = fromBase64(value);
    if (key.byteLength !== 32) throw new Error('Invalid key length');
    return key;
  } catch {
    throw new ExternalDatabaseError('External database encryption is not configured. Contact FBNEX support.', 503);
  }
}

export async function encryptConnectionString(value: string, rawKey: Uint8Array): Promise<string> {
  const key = await importEncryptionKey(rawKey, ['encrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, textEncoder.encode(value));
  return `v1:${toBase64(nonce)}:${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptConnectionString(value: string, rawKey: Uint8Array): Promise<string> {
  const [version, nonceValue, ciphertextValue, extra] = value.split(':');
  if (version !== 'v1' || !nonceValue || !ciphertextValue || extra !== undefined) {
    throw new ExternalDatabaseError('The saved database connection could not be read. Contact FBNEX support.', 500);
  }
  try {
    const key = await importEncryptionKey(rawKey, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(nonceValue)) },
      key,
      toArrayBuffer(fromBase64(ciphertextValue)),
    );
    return textDecoder.decode(plaintext);
  } catch {
    throw new ExternalDatabaseError('The saved database connection could not be read. Contact FBNEX support.', 500);
  }
}
