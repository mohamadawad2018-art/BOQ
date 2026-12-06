const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function normalizePasscode(raw: string): string {
  return raw.trim();
}

export function generateRandomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function generateReadableAccessCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `BOQ-${chars.slice(0, 3).join('')}${chars.slice(3).join('')}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export async function derivePassLookupId(rawCode: string): Promise<string> {
  const normalized = normalizePasscode(rawCode);
  const digest = await sha256Hex(`BOQ_PASS_LOOKUP_V1:${normalized}`);
  return digest.slice(0, 32);
}

export async function deriveUserAccountId(rawName: string): Promise<string> {
  const normalized = rawName.trim().replace(/\s+/g, ' ').toLowerCase();
  const digest = await sha256Hex(`BOQ_USER_ACCOUNT_V1:${normalized}`);
  return `usr_${digest.slice(0, 24)}`;
}

export async function deriveIpHintId(ipAddress: string): Promise<string> {
  const cleanIp = ipAddress.trim().toLowerCase();
  const digest = await sha256Hex(`BOQ_IP_HINT_V1:${cleanIp}`);
  return `ip_${digest.slice(0, 32)}`;
}

export async function hashPasscodePBKDF2(
  rawCode: string,
  saltHex: string
): Promise<string> {
  const normalized = normalizePasscode(rawCode);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(normalized),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyPasscodePBKDF2(
  rawCode: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!rawCode.trim() || !saltHex || !expectedHashHex) return false;
  const computed = await hashPasscodePBKDF2(rawCode, saltHex);
  return constantTimeEqual(computed, expectedHashHex.toLowerCase());
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDateExpired(expiresAt?: string): boolean {
  if (!expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) return false;
  return getTodayIsoDate() > expiresAt;
}

export function generateInviteToken(): string {
  return `lnk_${generateRandomHex(12)}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function generateOwnerRsaKeyPair(): Promise<{
  publicKeyJwk: string;
  privateKeyJwk: string;
}> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );
  const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    publicKeyJwk: JSON.stringify(pub),
    privateKeyJwk: JSON.stringify(priv),
  };
}

export async function encryptPasscodeForOwner(
  rawPasscode: string,
  publicKeyJwkStr: string
): Promise<string> {
  const jwk = JSON.parse(publicKeyJwkStr) as JsonWebKey;
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );
  const encoded = new TextEncoder().encode(normalizePasscode(rawPasscode));
  const encrypted = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, encoded);
  return uint8ToBase64(new Uint8Array(encrypted));
}

export async function decryptPasscodeForOwner(
  cipherBase64: string,
  privateKeyJwkStr: string
): Promise<string | null> {
  if (!cipherBase64 || !privateKeyJwkStr) return null;
  try {
    const jwk = JSON.parse(privateKeyJwkStr) as JsonWebKey;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt']
    );
    const cipherBytes = base64ToUint8(cipherBase64);
    const cipherBuf = cipherBytes.buffer.slice(
      cipherBytes.byteOffset,
      cipherBytes.byteOffset + cipherBytes.byteLength
    ) as ArrayBuffer;
    const decrypted = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, key, cipherBuf);
    return new TextDecoder().decode(decrypted);
  } catch {
    return null;
  }
}
