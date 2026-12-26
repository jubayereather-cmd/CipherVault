import type { AccountCategory, TotpAccount, TotpAlgorithm } from '../types/vault';

const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_CHARS[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_CHARS[(value << (5 - bits)) & 31];
  }
  return output;
}

function readVarint(buf: Uint8Array, pos: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let idx = pos;
  while (idx < buf.length) {
    const byte = buf[idx++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, next: idx };
    }
    shift += 7;
    if (shift > 35) throw new Error('Malformed migration data.');
  }
  throw new Error('Unexpected end of migration data.');
}

function guessCategory(issuer: string): AccountCategory {
  const lower = issuer.toLowerCase();
  if (/bank|chase|stripe|coinbase|kraken|binance|paypal|wise|revolut|robinhood|fidelity|schwab/.test(lower)) {
    return 'Finance';
  }
  if (/github|gitlab|aws|azure|google cloud|cloudflare|digitalocean|vercel|npm|docker|linear|jira|ssh|tailscale/.test(lower)) {
    return 'Developer';
  }
  if (/slack|microsoft|okta|zoom|notion|figma|atlassian|dropbox|work|office|salesforce/.test(lower)) {
    return 'Work';
  }
  if (/discord|reddit|instagram|twitter|facebook|tiktok|linkedin|snapchat|twitch|x\.com/.test(lower)) {
    return 'Social';
  }
  return 'Personal';
}

export interface MigratedOtpAccount {
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: 6 | 7 | 8;
  period: number;
  category: AccountCategory;
}

function parseOtpParameters(buf: Uint8Array): MigratedOtpAccount | null {
  const decoder = new TextDecoder();
  let secretBytes: Uint8Array | null = null;
  let name = '';
  let issuer = '';
  let algCode = 1; // 1 = SHA1, 2 = SHA256, 3 = SHA512
  let digitsCode = 1; // 1 = 6, 2 = 8
  let otpType = 2; // 2 = TOTP, 1 = HOTP

  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;

    if (wireType === 2) {
      const len = readVarint(buf, pos);
      pos = len.next;
      if (pos + len.value > buf.length) throw new Error('Corrupted migration entry.');
      const slice = buf.subarray(pos, pos + len.value);
      pos += len.value;

      if (fieldNumber === 1) secretBytes = slice;
      else if (fieldNumber === 2) name = decoder.decode(slice);
      else if (fieldNumber === 3) issuer = decoder.decode(slice);
    } else if (wireType === 0) {
      const val = readVarint(buf, pos);
      pos = val.next;
      if (fieldNumber === 4) algCode = val.value;
      else if (fieldNumber === 5) digitsCode = val.value;
      else if (fieldNumber === 6) otpType = val.value;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      throw new Error('Unsupported migration field format.');
    }
  }

  // Only import time-based (TOTP) accounts
  if (otpType !== 2 || !secretBytes || secretBytes.length === 0) {
    return null;
  }

  let labelIssuer = '';
  let accountName = name;
  if (name.includes(':')) {
    const idx = name.indexOf(':');
    labelIssuer = name.slice(0, idx).trim();
    accountName = name.slice(idx + 1).trim();
  }

  const finalIssuer = (issuer || labelIssuer || 'Account').trim().slice(0, 64);
  const finalAccount = (accountName || 'Default').trim().slice(0, 120);
  const algorithm: TotpAlgorithm =
    algCode === 2 ? 'SHA256' : algCode === 3 ? 'SHA512' : 'SHA1';
  const digits: 6 | 7 | 8 = digitsCode === 2 ? 8 : 6;

  return {
    issuer: finalIssuer,
    accountName: finalAccount,
    secret: encodeBase32(secretBytes),
    algorithm,
    digits,
    period: 30,
    category: guessCategory(finalIssuer),
  };
}

export function isGoogleMigrationUri(raw: string): boolean {
  return raw.trim().toLowerCase().startsWith('otpauth-migration://');
}

export function parseGoogleMigrationUri(rawUri: string): MigratedOtpAccount[] {
  let url: URL;
  try {
    url = new URL(rawUri.trim());
  } catch {
    throw new Error('Invalid Google Authenticator transfer link.');
  }

  if (url.protocol !== 'otpauth-migration:') {
    throw new Error('Not a Google Authenticator migration link.');
  }

  const dataParam = url.searchParams.get('data');
  if (!dataParam) {
    throw new Error('No account data found in migration link.');
  }

  // Decode URL-safe/standard base64
  const normalizedB64 = dataParam.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalizedB64.padEnd(normalizedB64.length + ((4 - (normalizedB64.length % 4)) % 4), '=');

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error('Malformed base64 data in transfer QR.');
  }

  if (binary.length > 64 * 1024) {
    throw new Error('Migration payload exceeds safety limit.');
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const results: MigratedOtpAccount[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;

    if (fieldNumber === 1 && wireType === 2) {
      const len = readVarint(bytes, pos);
      pos = len.next;
      if (pos + len.value > bytes.length) throw new Error('Corrupted migration payload.');
      const entryBytes = bytes.subarray(pos, pos + len.value);
      pos += len.value;
      const parsed = parseOtpParameters(entryBytes);
      if (parsed) results.push(parsed);
    } else if (wireType === 0) {
      pos = readVarint(bytes, pos).next;
    } else if (wireType === 2) {
      const len = readVarint(bytes, pos);
      pos = len.next + len.value;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }

  if (results.length === 0) {
    throw new Error('No time-based (TOTP) accounts found in this transfer QR.');
  }

  return results;
}

export function buildOtpAuthUri(account: Pick<TotpAccount, 'issuer' | 'accountName' | 'secret' | 'algorithm' | 'digits' | 'period'>): string {
  const label = `${encodeURIComponent(account.issuer)}:${encodeURIComponent(account.accountName)}`;
  const params = new URLSearchParams({
    secret: account.secret,
    issuer: account.issuer,
    algorithm: account.algorithm,
    digits: String(account.digits),
    period: String(account.period),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
