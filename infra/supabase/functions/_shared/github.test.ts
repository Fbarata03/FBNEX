// Checks that the private keys GitHub hands out (PKCS#1) and PKCS#8 keys both import and sign.
// Run: deno test --node-modules-dir=auto infra/supabase/functions/_shared/github.test.ts
import { generateKeyPairSync } from 'node:crypto';
import { pemToPkcs8 } from './github.ts';

const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const message = new TextEncoder().encode('fbnex');

function keyPair(type: 'pkcs1' | 'pkcs8') {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type, format: 'pem' },
  });
}

async function signsAndVerifies(privatePem: string, publicDer: Uint8Array<ArrayBuffer>) {
  const privateKey = await crypto.subtle.importKey('pkcs8', pemToPkcs8(privatePem), algorithm, false, ['sign']);
  const publicKey = await crypto.subtle.importKey('spki', publicDer, algorithm, false, ['verify']);
  const signature = await crypto.subtle.sign(algorithm, privateKey, message);
  if (!await crypto.subtle.verify(algorithm, publicKey, signature, message)) throw new Error('signature does not verify');
}

for (const type of ['pkcs1', 'pkcs8'] as const) {
  Deno.test(`imports a ${type} private key`, async () => {
    const { privateKey, publicKey } = keyPair(type);
    await signsAndVerifies(privateKey as string, Uint8Array.from(publicKey as Uint8Array));
  });
}

Deno.test('imports a key stored with escaped newlines', async () => {
  const { privateKey, publicKey } = keyPair('pkcs1');
  await signsAndVerifies((privateKey as string).replaceAll('\n', '\\n'), Uint8Array.from(publicKey as Uint8Array));
});
