/**
 * Generates PBKDF2-HMAC-SHA256 password hashes compatible with Web Crypto API in Cloudflare Workers.
 * Usage: node scripts/generate-seed-hash.mjs <password1> [password2...]
 */
const ITERATIONS = 100000;

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function generatePasswordHash(plainText) {
  const encoder = new TextEncoder();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(plainText),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hashBytes = new Uint8Array(derivedBits);
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${toHex(hashBytes)}`;
}

const args = process.argv.slice(2);
if (args.length > 0) {
  for (const pwd of args) {
    const hash = await generatePasswordHash(pwd);
    console.log(`${pwd} => ${hash}`);
  }
}
