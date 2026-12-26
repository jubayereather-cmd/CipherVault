import type {
  EncryptedVaultEnvelope,
  EncryptedVaultEnvelopeV1,
  EncryptedVaultEnvelopeV2,
  KeyWrapBlock,
  VaultPayload,
} from '../types/vault';

export const KDF_ITERATIONS = 600_000;
const SALT_BYTES = 32;
const IV_BYTES = 12;
const DEK_BYTES = 32;
const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const MIN_ITERATIONS = 310_000;
const MAX_ITERATIONS = 2_000_000;

// Unambiguous Crockford-like alphabet (no 0/O, 1/I confusion)
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// 256 short, distinct, easy-to-spell English words (exact 1 byte = 8 bits/word => 96-bit 12-word phrase)
export const RECOVERY_WORDS: readonly string[] = [
  'acid', 'acorn', 'actor', 'agent', 'agree', 'album', 'alert', 'almond',
  'amber', 'anchor', 'angel', 'apple', 'apron', 'arch', 'arena', 'armor',
  'arrow', 'artist', 'atlas', 'atom', 'attic', 'audio', 'author', 'autumn',
  'badge', 'baker', 'bamboo', 'banner', 'basin', 'beach', 'beacon', 'bench',
  'berry', 'birch', 'blade', 'blank', 'bloom', 'board', 'bonus', 'border',
  'bottle', 'branch', 'brass', 'brave', 'breeze', 'brick', 'bridge', 'bronze',
  'brook', 'brush', 'cabin', 'cable', 'cactus', 'camel', 'camera', 'camp',
  'canal', 'candle', 'candy', 'cannon', 'canyon', 'carbon', 'cargo', 'carpet',
  'castle', 'cedar', 'celery', 'cement', 'chair', 'chalk', 'charm', 'chase',
  'cherry', 'chest', 'choice', 'chrome', 'cider', 'cigar', 'circle', 'citron',
  'clamp', 'clay', 'clever', 'cliff', 'climb', 'clock', 'cloth', 'cloud',
  'clover', 'coach', 'cobalt', 'coffee', 'comet', 'comic', 'copper', 'coral',
  'cotton', 'couch', 'county', 'course', 'crane', 'crate', 'creek', 'crest',
  'crisp', 'crown', 'crystal', 'curve', 'dagger', 'dairy', 'dance', 'dawn',
  'delta', 'denim', 'desert', 'desk', 'dial', 'diary', 'diesel', 'dinner',
  'dock', 'domain', 'donkey', 'donut', 'dragon', 'drawer', 'drift', 'drum',
  'eagle', 'earth', 'echo', 'editor', 'elbow', 'elder', 'ember', 'emerald',
  'engine', 'envoy', 'epoch', 'essay', 'fabric', 'fable', 'falcon', 'family',
  'farmer', 'faucet', 'feather', 'fence', 'ferry', 'fiber', 'field', 'filter',
  'finger', 'flame', 'flask', 'flight', 'flint', 'flower', 'flute', 'focus',
  'folder', 'forest', 'fossil', 'fountain', 'frame', 'frost', 'fruit', 'gadget',
  'galaxy', 'garden', 'garlic', 'gate', 'gauge', 'gentle', 'giant', 'ginger',
  'glacier', 'glass', 'globe', 'glove', 'golden', 'grain', 'granite', 'grape',
  'grass', 'gravel', 'green', 'grid', 'grove', 'guard', 'guitar', 'hammer',
  'harbor', 'harvest', 'hazard', 'helmet', 'herbal', 'honey', 'horizon', 'horse',
  'hotel', 'house', 'hunter', 'icicle', 'index', 'indigo', 'ink', 'insect',
  'island', 'ivory', 'jacket', 'jaguar', 'jasper', 'jewel', 'jigsaw', 'jungle',
  'junior', 'kettle', 'key', 'kiosk', 'kitten', 'ladder', 'lagoon', 'lantern',
  'laptop', 'laurel', 'lava', 'lemon', 'lens', 'letter', 'lever', 'lichen',
  'lilac', 'linen', 'lizard', 'lobster', 'locker', 'lodge', 'lotus', 'magnet',
  'mango', 'maple', 'marble', 'margin', 'market', 'meadow', 'melon', 'metal',
  'meter', 'mint', 'mirror', 'mist', 'model', 'modern', 'monkey', 'moon',
];

const RECOVERY_WORD_SET = new Set<string>(RECOVERY_WORDS);

export type RecoveryFormat = 'phrase12' | 'code24';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  if (typeof base64 !== 'string' || base64.length === 0) {
    throw new Error('Invalid encoded data.');
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new Error('Invalid backup or vault format.');
  }
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeAad(label: string): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(label);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buffer);
  out.set(encoded);
  return out;
}

function buildV1Aad(version: number, iterations: number, saltB64: string): Uint8Array<ArrayBuffer> {
  return encodeAad(`ciphervault-e2ee:v${version}:PBKDF2-SHA256:${iterations}:AES-256-GCM:${saltB64}`);
}

function buildWrapAad(purpose: 'password' | 'recovery', iterations: number, saltB64: string): Uint8Array<ArrayBuffer> {
  return encodeAad(`ciphervault-e2ee:v2:wrap:${purpose}:PBKDF2-SHA256:${iterations}:${saltB64}`);
}

function buildPayloadV2Aad(createdAt: string): Uint8Array<ArrayBuffer> {
  return encodeAad(`ciphervault-e2ee:v2:payload:AES-256-GCM:${createdAt}`);
}

export function generateSaltB64(): string {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  return bytesToBase64(salt);
}

export function generateRandomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateRecoveryKey(): string {
  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  const chars: string[] = [];
  for (let i = 0; i < 24; i++) {
    chars.push(RECOVERY_ALPHABET[randomBytes[i] % RECOVERY_ALPHABET.length]);
  }
  randomBytes.fill(0);
  const joined = chars.join('');
  return joined.match(/.{1,4}/g)?.join('-') ?? joined;
}

export function generateRecoveryPhrase(): string {
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  const picked: string[] = [];
  for (let i = 0; i < 12; i++) {
    picked.push(RECOVERY_WORDS[randomBytes[i]]);
  }
  randomBytes.fill(0);
  return picked.join(' ');
}

export function generateRecoverySecret(format: RecoveryFormat = 'phrase12'): string {
  return format === 'code24' ? generateRecoveryKey() : generateRecoveryPhrase();
}

export function isRecoveryPhraseString(raw: string): boolean {
  const words = raw.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  return words.length === 12;
}

export function normalizeRecoveryPhrase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .join(' ');
}

export function normalizeRecoveryKey(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRecoveryPhraseFormat(raw: string): boolean {
  const words = raw
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (words.length !== 12) return false;
  return words.every((w) => RECOVERY_WORD_SET.has(w));
}

export function isValidRecoveryKeyFormat(raw: string): boolean {
  const normalized = normalizeRecoveryKey(raw);
  if (normalized.length !== 24) return false;
  for (let i = 0; i < normalized.length; i++) {
    if (!RECOVERY_ALPHABET.includes(normalized[i])) return false;
  }
  return true;
}

export function isValidRecoveryInput(raw: string): boolean {
  return isValidRecoveryPhraseFormat(raw) || isValidRecoveryKeyFormat(raw);
}

export function normalizeRecoverySecret(raw: string): string {
  if (isValidRecoveryPhraseFormat(raw)) {
    return normalizeRecoveryPhrase(raw);
  }
  return normalizeRecoveryKey(raw);
}

async function deriveWrappingKey(
  secret: string,
  saltB64: string,
  iterations: number = KDF_ITERATIONS
): Promise<CryptoKey> {
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error('Unsupported encryption parameters.');
  }
  const secretBytes = encoder.encode(secret);
  const saltBytes = base64ToBytes(saltB64);

  const keyMaterial = await crypto.subtle.importKey('raw', secretBytes, 'PBKDF2', false, ['deriveKey']);
  secretBytes.fill(0);

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );
}

async function importDek(rawDek: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function wrapRawDek(
  rawDek: Uint8Array<ArrayBuffer>,
  secret: string,
  purpose: 'password' | 'recovery',
  iterations: number = KDF_ITERATIONS
): Promise<KeyWrapBlock> {
  const salt = generateSaltB64();
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);

  const ivBuffer = new ArrayBuffer(IV_BYTES);
  const ivBytes = new Uint8Array(ivBuffer);
  crypto.getRandomValues(ivBytes);

  const wrappedBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildWrapAad(purpose, iterations, salt),
      tagLength: 128,
    },
    wrappingKey,
    rawDek
  );

  return {
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt,
    iv: bytesToBase64(ivBytes),
    wrappedKey: bytesToBase64(new Uint8Array(wrappedBuffer)),
  };
}

async function unwrapRawDek(
  wrap: KeyWrapBlock,
  secret: string,
  purpose: 'password' | 'recovery'
): Promise<Uint8Array<ArrayBuffer>> {
  const wrappingKey = await deriveWrappingKey(secret, wrap.salt, wrap.iterations);
  const ivBytes = base64ToBytes(wrap.iv);
  if (ivBytes.byteLength !== IV_BYTES) {
    throw new Error('Invalid encryption vector.');
  }
  const wrappedBytes = base64ToBytes(wrap.wrappedKey);

  const rawBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildWrapAad(purpose, wrap.iterations, wrap.salt),
      tagLength: 128,
    },
    wrappingKey,
    wrappedBytes
  );
  if (rawBuffer.byteLength !== DEK_BYTES) {
    throw new Error('Key verification failed.');
  }
  return new Uint8Array(rawBuffer);
}

async function encryptPayloadV2Bytes(
  payload: VaultPayload,
  dekKey: CryptoKey,
  createdAt: string
): Promise<{ iv: string; ciphertext: string; updatedAt: string }> {
  const ivBuffer = new ArrayBuffer(IV_BYTES);
  const ivBytes = new Uint8Array(ivBuffer);
  crypto.getRandomValues(ivBytes);

  const now = new Date().toISOString();
  const normalizedPayload: VaultPayload = {
    ...payload,
    updatedAt: now,
  };
  const plaintext = encoder.encode(JSON.stringify(normalizedPayload));

  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildPayloadV2Aad(createdAt),
      tagLength: 128,
    },
    dekKey,
    plaintext
  );
  plaintext.fill(0);

  return {
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: now,
  };
}

async function decryptPayloadV2(
  envelope: EncryptedVaultEnvelopeV2,
  dekKey: CryptoKey
): Promise<VaultPayload> {
  const ivBytes = base64ToBytes(envelope.iv);
  if (ivBytes.byteLength !== IV_BYTES) {
    throw new Error('Invalid vector length.');
  }
  const cipherBytes = base64ToBytes(envelope.ciphertext);

  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildPayloadV2Aad(envelope.createdAt),
      tagLength: 128,
    },
    dekKey,
    cipherBytes
  );

  const plainBytes = new Uint8Array(plainBuffer);
  const jsonText = decoder.decode(plainBytes);
  plainBytes.fill(0);

  const parsed = JSON.parse(jsonText) as unknown;
  if (!isValidVaultPayload(parsed)) {
    throw new Error('Vault data failed integrity verification.');
  }
  return parsed;
}

export async function createDualWrappedVault(
  payload: VaultPayload,
  password: string,
  iterations: number = KDF_ITERATIONS,
  recoveryFormat: RecoveryFormat = 'phrase12'
): Promise<{
  envelope: EncryptedVaultEnvelopeV2;
  key: CryptoKey;
  recoveryKey: string;
}> {
  const recoveryKey = generateRecoverySecret(recoveryFormat);
  const normalizedRecovery = normalizeRecoverySecret(recoveryKey);

  const rawDekBuffer = new ArrayBuffer(DEK_BYTES);
  const rawDek = new Uint8Array(rawDekBuffer);
  crypto.getRandomValues(rawDek);

  try {
    const [passwordWrap, recoveryWrap, dekKey] = await Promise.all([
      wrapRawDek(rawDek, password, 'password', iterations),
      wrapRawDek(rawDek, normalizedRecovery, 'recovery', iterations),
      importDek(rawDek),
    ]);

    const enrichedPayload: VaultPayload = {
      ...payload,
      recoveryKeyCreatedAt: new Date().toISOString(),
    };

    const encrypted = await encryptPayloadV2Bytes(enrichedPayload, dekKey, payload.createdAt);

    const envelope: EncryptedVaultEnvelopeV2 = {
      format: 'ciphervault-e2ee',
      version: 2,
      cipher: 'AES-256-GCM',
      passwordWrap,
      recoveryWrap,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      createdAt: payload.createdAt,
      updatedAt: encrypted.updatedAt,
    };

    return { envelope, key: dekKey, recoveryKey };
  } finally {
    rawDek.fill(0);
  }
}

export async function createEncryptedBackupEnvelope(
  payload: VaultPayload,
  password: string,
  iterations: number = KDF_ITERATIONS
): Promise<EncryptedVaultEnvelopeV1> {
  const saltB64 = generateSaltB64();
  const key = await deriveWrappingKey(password, saltB64, iterations);
  const ivBuffer = new ArrayBuffer(IV_BYTES);
  const ivBytes = new Uint8Array(ivBuffer);
  crypto.getRandomValues(ivBytes);

  const now = new Date().toISOString();
  const plaintext = encoder.encode(JSON.stringify({ ...payload, updatedAt: now }));
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildV1Aad(1, iterations, saltB64),
      tagLength: 128,
    },
    key,
    plaintext
  );
  plaintext.fill(0);

  return {
    format: 'ciphervault-e2ee',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: saltB64,
    cipher: 'AES-256-GCM',
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    createdAt: payload.createdAt,
    updatedAt: now,
  };
}

export async function reEncryptExistingEnvelope(
  currentEnvelope: EncryptedVaultEnvelope,
  payload: VaultPayload,
  key: CryptoKey
): Promise<EncryptedVaultEnvelope> {
  if (currentEnvelope.version === 2) {
    const encrypted = await encryptPayloadV2Bytes(payload, key, currentEnvelope.createdAt);
    return {
      ...currentEnvelope,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      updatedAt: encrypted.updatedAt,
    };
  }

  // Legacy v1 path
  const ivBuffer = new ArrayBuffer(IV_BYTES);
  const ivBytes = new Uint8Array(ivBuffer);
  crypto.getRandomValues(ivBytes);

  const now = new Date().toISOString();
  const plaintext = encoder.encode(JSON.stringify({ ...payload, updatedAt: now }));
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildV1Aad(1, currentEnvelope.iterations, currentEnvelope.salt),
      tagLength: 128,
    },
    key,
    plaintext
  );
  plaintext.fill(0);

  return {
    ...currentEnvelope,
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: now,
  };
}

export async function unlockEncryptedEnvelope(
  envelope: EncryptedVaultEnvelope,
  password: string
): Promise<{
  payload: VaultPayload;
  key: CryptoKey;
  upgradedEnvelope?: EncryptedVaultEnvelopeV2;
  newRecoveryKey?: string;
}> {
  if (!isValidEnvelope(envelope)) {
    throw new Error('Vault file is corrupted or incomplete.');
  }

  if (envelope.version === 2) {
    const rawDek = await unwrapRawDek(envelope.passwordWrap, password, 'password');
    try {
      const dekKey = await importDek(rawDek);
      const payload = await decryptPayloadV2(envelope, dekKey);
      return { payload, key: dekKey };
    } finally {
      rawDek.fill(0);
    }
  }

  // Legacy v1 envelope: decrypt and seamlessly upgrade to v2 with a fresh Recovery Key
  const v1Key = await deriveWrappingKey(password, envelope.salt, envelope.iterations);
  const ivBytes = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.ciphertext);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes,
      additionalData: buildV1Aad(1, envelope.iterations, envelope.salt),
      tagLength: 128,
    },
    v1Key,
    cipherBytes
  );
  const plainBytes = new Uint8Array(plainBuffer);
  const jsonText = decoder.decode(plainBytes);
  plainBytes.fill(0);

  const parsed = JSON.parse(jsonText) as unknown;
  if (!isValidVaultPayload(parsed)) {
    throw new Error('Vault data verification failed.');
  }

  const upgraded = await createDualWrappedVault(parsed, password, KDF_ITERATIONS);
  return {
    payload: { ...parsed, recoveryKeyCreatedAt: new Date().toISOString() },
    key: upgraded.key,
    upgradedEnvelope: upgraded.envelope,
    newRecoveryKey: upgraded.recoveryKey,
  };
}

export async function recoverVaultWithRecoveryKey(
  envelope: EncryptedVaultEnvelope,
  rawRecoveryKey: string,
  newMasterPassword: string,
  rotateRecoveryKey: boolean = false,
  nextRecoveryFormat: RecoveryFormat = 'phrase12'
): Promise<{
  envelope: EncryptedVaultEnvelopeV2;
  payload: VaultPayload;
  key: CryptoKey;
  rotatedRecoveryKey?: string;
}> {
  if (envelope.version !== 2) {
    throw new Error('This vault uses a legacy format. Please restore from a backup file.');
  }
  if (!isValidRecoveryInput(rawRecoveryKey)) {
    throw new Error('Enter a valid 12-word recovery phrase or 24-character secret code.');
  }
  const normalized = normalizeRecoverySecret(rawRecoveryKey);

  const rawDek = await unwrapRawDek(envelope.recoveryWrap, normalized, 'recovery');
  try {
    const dekKey = await importDek(rawDek);
    const payload = await decryptPayloadV2(envelope, dekKey);
    const passwordWrap = await wrapRawDek(rawDek, newMasterPassword, 'password', KDF_ITERATIONS);

    let recoveryWrap = envelope.recoveryWrap;
    let rotatedRecoveryKey: string | undefined;
    let nextRecoveryCreatedAt = payload.recoveryKeyCreatedAt;

    if (rotateRecoveryKey) {
      rotatedRecoveryKey = generateRecoverySecret(nextRecoveryFormat);
      recoveryWrap = await wrapRawDek(
        rawDek,
        normalizeRecoverySecret(rotatedRecoveryKey),
        'recovery',
        KDF_ITERATIONS
      );
      nextRecoveryCreatedAt = new Date().toISOString();
    }

    const updatedPayload: VaultPayload = {
      ...payload,
      recoveryKeyCreatedAt: nextRecoveryCreatedAt,
      updatedAt: new Date().toISOString(),
    };
    const encrypted = await encryptPayloadV2Bytes(updatedPayload, dekKey, envelope.createdAt);

    const nextEnvelope: EncryptedVaultEnvelopeV2 = {
      ...envelope,
      passwordWrap,
      recoveryWrap,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      updatedAt: encrypted.updatedAt,
    };

    return { envelope: nextEnvelope, payload: updatedPayload, key: dekKey, rotatedRecoveryKey };
  } finally {
    rawDek.fill(0);
  }
}

export async function changeVaultMasterPassword(
  envelope: EncryptedVaultEnvelope,
  currentPassword: string,
  newPassword: string,
  currentPayload: VaultPayload
): Promise<{
  envelope: EncryptedVaultEnvelopeV2;
  key: CryptoKey;
  newRecoveryKey?: string;
}> {
  if (envelope.version === 2) {
    const rawDek = await unwrapRawDek(envelope.passwordWrap, currentPassword, 'password');
    try {
      const passwordWrap = await wrapRawDek(rawDek, newPassword, 'password', KDF_ITERATIONS);
      const dekKey = await importDek(rawDek);
      const encrypted = await encryptPayloadV2Bytes(currentPayload, dekKey, envelope.createdAt);
      return {
        envelope: {
          ...envelope,
          passwordWrap,
          iv: encrypted.iv,
          ciphertext: encrypted.ciphertext,
          updatedAt: encrypted.updatedAt,
        },
        key: dekKey,
      };
    } finally {
      rawDek.fill(0);
    }
  }

  // Upgrade legacy v1 when changing password
  await unlockEncryptedEnvelope(envelope, currentPassword);
  const created = await createDualWrappedVault(currentPayload, newPassword, KDF_ITERATIONS);
  return {
    envelope: created.envelope,
    key: created.key,
    newRecoveryKey: created.recoveryKey,
  };
}

export async function regenerateRecoveryKey(
  envelope: EncryptedVaultEnvelope,
  currentPassword: string,
  currentPayload: VaultPayload,
  recoveryFormat: RecoveryFormat = 'phrase12'
): Promise<{
  envelope: EncryptedVaultEnvelopeV2;
  payload: VaultPayload;
  key: CryptoKey;
  recoveryKey: string;
}> {
  if (envelope.version !== 2) {
    const created = await createDualWrappedVault(
      currentPayload,
      currentPassword,
      KDF_ITERATIONS,
      recoveryFormat
    );
    return {
      envelope: created.envelope,
      payload: { ...currentPayload, recoveryKeyCreatedAt: new Date().toISOString() },
      key: created.key,
      recoveryKey: created.recoveryKey,
    };
  }

  const rawDek = await unwrapRawDek(envelope.passwordWrap, currentPassword, 'password');
  try {
    const recoveryKey = generateRecoverySecret(recoveryFormat);
    const recoveryWrap = await wrapRawDek(
      rawDek,
      normalizeRecoverySecret(recoveryKey),
      'recovery',
      KDF_ITERATIONS
    );
    const dekKey = await importDek(rawDek);
    const updatedPayload: VaultPayload = {
      ...currentPayload,
      recoveryKeyCreatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const encrypted = await encryptPayloadV2Bytes(updatedPayload, dekKey, envelope.createdAt);

    return {
      envelope: {
        ...envelope,
        recoveryWrap,
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        updatedAt: encrypted.updatedAt,
      },
      payload: updatedPayload,
      key: dekKey,
      recoveryKey,
    };
  } finally {
    rawDek.fill(0);
  }
}

function isValidKeyWrapBlock(value: unknown): value is KeyWrapBlock {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.kdf !== 'PBKDF2-SHA256') return false;
  if (
    typeof obj.iterations !== 'number' ||
    !Number.isInteger(obj.iterations) ||
    obj.iterations < MIN_ITERATIONS ||
    obj.iterations > MAX_ITERATIONS
  ) {
    return false;
  }
  if (typeof obj.salt !== 'string' || obj.salt.length < 24 || obj.salt.length > 128) return false;
  if (typeof obj.iv !== 'string' || obj.iv.length < 12 || obj.iv.length > 32) return false;
  if (typeof obj.wrappedKey !== 'string' || obj.wrappedKey.length < 32) return false;
  return true;
}

export function isValidEnvelope(value: unknown): value is EncryptedVaultEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.format !== 'ciphervault-e2ee') return false;
  if (obj.cipher !== 'AES-256-GCM') return false;
  if (typeof obj.iv !== 'string' || obj.iv.length < 12 || obj.iv.length > 32) return false;
  if (typeof obj.ciphertext !== 'string' || obj.ciphertext.length < 16) return false;
  if (typeof obj.createdAt !== 'string' || typeof obj.updatedAt !== 'string') return false;

  if (obj.version === 2) {
    return isValidKeyWrapBlock(obj.passwordWrap) && isValidKeyWrapBlock(obj.recoveryWrap);
  }

  if (obj.version === 1) {
    if (obj.kdf !== 'PBKDF2-SHA256') return false;
    if (
      typeof obj.iterations !== 'number' ||
      !Number.isInteger(obj.iterations) ||
      obj.iterations < MIN_ITERATIONS ||
      obj.iterations > MAX_ITERATIONS
    ) {
      return false;
    }
    if (typeof obj.salt !== 'string' || obj.salt.length < 24 || obj.salt.length > 128) return false;
    return true;
  }

  return false;
}

function isValidVaultPayload(value: unknown): value is VaultPayload {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return false;
  if (typeof obj.ownerLabel !== 'string') return false;
  if (!Array.isArray(obj.accounts)) return false;
  if (!obj.settings || typeof obj.settings !== 'object') return false;
  for (const acc of obj.accounts) {
    if (!acc || typeof acc !== 'object') return false;
    const item = acc as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      typeof item.issuer !== 'string' ||
      typeof item.secret !== 'string'
    ) {
      return false;
    }
  }
  return true;
}

export function getEnvelopeIterations(envelope: EncryptedVaultEnvelope | null): number {
  if (!envelope) return KDF_ITERATIONS;
  if (envelope.version === 2) return envelope.passwordWrap.iterations;
  return envelope.iterations;
}

export function parseBackupFileText(rawText: string): EncryptedVaultEnvelope {
  if (rawText.length > MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the 5 MB safety limit.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Not a valid CipherVault encrypted backup file.');
  }
  if (!isValidEnvelope(parsed)) {
    throw new Error('Unsupported or tampered backup format.');
  }
  return parsed;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  entropyBits: number;
  feedback: string[];
  meetsMinimum: boolean;
}

const COMMON_WEAK_SUBSTRINGS = [
  'password',
  '123456',
  'qwerty',
  'admin',
  'welcome',
  'ciphervault',
  'letmein',
  'iloveyou',
  'abc123',
];

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: 'Enter a password',
      entropyBits: 0,
      feedback: ['Use at least 12 characters for strong protection.'],
      meetsMinimum: false,
    };
  }

  let charsetSize = 0;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  if (hasLower) charsetSize += 26;
  if (hasUpper) charsetSize += 26;
  if (hasDigit) charsetSize += 10;
  if (hasSymbol) charsetSize += 33;

  const uniqueChars = new Set(password).size;
  let entropy = password.length * Math.log2(Math.max(charsetSize, 1));

  const feedback: string[] = [];
  const lower = password.toLowerCase();

  if (COMMON_WEAK_SUBSTRINGS.some((word) => lower.includes(word))) {
    entropy *= 0.45;
    feedback.push('Avoid common words or sequences.');
  }
  if (uniqueChars < Math.min(password.length * 0.55, 10)) {
    entropy *= 0.7;
    feedback.push('Avoid repeating characters.');
  }
  if (password.length < 12) {
    feedback.push('Use 12 or more characters.');
  }
  const classes = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  if (classes < 3 && password.length < 18) {
    feedback.push('Mix uppercase, lowercase, numbers, or symbols.');
  }

  const entropyBits = Math.max(0, Math.round(entropy));
  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let label = 'Very weak';

  if (entropyBits >= 85 && password.length >= 14) {
    score = 4;
    label = 'Very strong';
  } else if (entropyBits >= 65 && password.length >= 12) {
    score = 3;
    label = 'Strong';
  } else if (entropyBits >= 45 && password.length >= 10) {
    score = 2;
    label = 'Fair';
  } else if (entropyBits >= 25) {
    score = 1;
    label = 'Weak';
  }

  const meetsMinimum = password.length >= 10 && score >= 2;
  if (feedback.length === 0) {
    feedback.push('Strong entropy for offline vault protection.');
  }

  return { score, label, entropyBits, feedback, meetsMinimum };
}

export function generateStrongPassphrase(): string {
  const words = [
    'amber', 'anchor', 'atlas', 'autumn', 'beacon', 'birch', 'breeze', 'canyon',
    'cedar', 'cinder', 'cobalt', 'compass', 'copper', 'crest', 'cypher', 'dawn',
    'delta', 'drift', 'ember', 'falcon', 'flint', 'forest', 'frost', 'glacier',
    'granite', 'harbor', 'horizon', 'ivory', 'jasper', 'juniper', 'kestrel', 'larch',
    'lantern', 'laurel', 'ledge', 'linen', 'marble', 'meadow', 'meridian', 'mineral',
    'moss', 'nectar', 'north', 'obsidian', 'onyx', 'orchid', 'osprey', 'pebble',
    'pine', 'prism', 'quartz', 'raven', 'redwood', 'ridge', 'river', 'saffron',
    'sage', 'sand', 'sierra', 'slate', 'solace', 'sparrow', 'spruce', 'stone',
    'summit', 'timber', 'topaz', 'tundra', 'umber', 'valley', 'vellum', 'willow',
  ];
  const randomBuffer = new Uint32Array(5);
  crypto.getRandomValues(randomBuffer);
  const picked: string[] = [];
  for (let i = 0; i < 4; i++) {
    const word = words[randomBuffer[i] % words.length];
    picked.push(word.charAt(0).toUpperCase() + word.slice(1));
  }
  const num = (randomBuffer[4] % 900) + 100;
  return `${picked.join('-')}-${num}`;
}

export function calculateLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts < 3) return 0;
  if (failedAttempts < 5) return 15_000;
  if (failedAttempts < 7) return 60_000;
  if (failedAttempts < 10) return 5 * 60_000;
  return 15 * 60_000;
}

export function buildRecoveryKitText(ownerLabel: string, recoveryKey: string, createdAt: string): string {
  const dateStr = new Date(createdAt).toLocaleString();
  const isPhrase = isRecoveryPhraseString(recoveryKey);
  const formattedSecret = isPhrase
    ? recoveryKey
        .trim()
        .split(/\s+/)
        .map((word, idx) => `${String(idx + 1).padStart(2, ' ')}. ${word}`)
        .reduce<string[]>((lines, item, idx) => {
          if (idx % 3 === 0) lines.push(`    ${item}`);
          else lines[lines.length - 1] += `     ${item}`;
          return lines;
        }, [])
        .join('\n')
    : `    ${recoveryKey}`;

  return [
    '====================================================',
    '  CipherVault — Emergency Recovery Kit',
    '====================================================',
    '',
    `Vault Name  : ${ownerLabel}`,
    `Created     : ${dateStr}`,
    `Type        : ${isPhrase ? '12-Word Recovery Phrase' : '24-Character Secret Code'}`,
    `Encryption  : AES-256-GCM + PBKDF2-SHA256 (600,000 rounds)`,
    '',
    isPhrase ? 'Your 12-Word Emergency Recovery Phrase:' : 'Your Emergency Secret Recovery Code:',
    '',
    formattedSecret,
    '',
    'Important Instructions:',
    '1. If you ever forget your master password, click',
    '   "Reset / Recover Vault" on the lock screen and enter',
    '   this phrase or code to keep all your 2FA codes intact.',
    '2. Store this kit in a safe, offline place.',
    '3. Never share this recovery phrase/code with anyone.',
    '====================================================',
  ].join('\n');
}
