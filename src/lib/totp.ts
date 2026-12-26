import type { AccountCategory, TotpAccount, TotpAlgorithm } from '../types/vault';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeBase32Secret(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/g, '');
}

export function isValidBase32Secret(raw: string): boolean {
  const cleaned = normalizeBase32Secret(raw);
  if (cleaned.length < 8) return false;
  for (let i = 0; i < cleaned.length; i++) {
    if (BASE32_ALPHABET.indexOf(cleaned[i]) === -1) {
      return false;
    }
  }
  return true;
}

function decodeBase32(raw: string): Uint8Array<ArrayBuffer> {
  const cleaned = normalizeBase32Secret(raw);
  if (cleaned.length === 0) {
    throw new Error('Secret key is empty.');
  }

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Secret key contains invalid Base32 characters (use A–Z and 2–7).');
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (output.length === 0) {
    throw new Error('Secret key is too short.');
  }

  const buffer = new ArrayBuffer(output.length);
  const bytes = new Uint8Array(buffer);
  bytes.set(output);
  return bytes;
}

function mapAlgorithmToWebCrypto(alg: TotpAlgorithm): 'SHA-1' | 'SHA-256' | 'SHA-512' {
  switch (alg) {
    case 'SHA256':
      return 'SHA-256';
    case 'SHA512':
      return 'SHA-512';
    case 'SHA1':
    default:
      return 'SHA-1';
  }
}

export async function generateTotpAtCounter(
  secret: string,
  counter: number,
  algorithm: TotpAlgorithm = 'SHA1',
  digits: 6 | 7 | 8 = 6
): Promise<string> {
  const keyBytes = decodeBase32(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    {
      name: 'HMAC',
      hash: mapAlgorithmToWebCrypto(algorithm),
    },
    false,
    ['sign']
  );

  const counterBuffer = new ArrayBuffer(8);
  const view = new DataView(counterBuffer);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBuffer));
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  const modulo = 10 ** digits;
  return (binary % modulo).toString().padStart(digits, '0');
}

export interface LiveTotpPair {
  current: string;
  next: string;
  remainingSeconds: number;
  period: number;
  progress: number;
}

export async function generateLiveTotp(
  account: Pick<TotpAccount, 'secret' | 'algorithm' | 'digits' | 'period'>,
  nowMs: number = Date.now()
): Promise<LiveTotpPair> {
  const period = Math.max(15, Math.min(120, Math.round(account.period || 30)));
  const epochSeconds = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSeconds / period);
  const elapsed = (nowMs / 1000) % period;
  const remainingSeconds = Math.max(1, Math.ceil(period - elapsed));
  const progress = Math.max(0, Math.min(1, (period - elapsed) / period));

  const [current, next] = await Promise.all([
    generateTotpAtCounter(account.secret, counter, account.algorithm, account.digits),
    generateTotpAtCounter(account.secret, counter + 1, account.algorithm, account.digits),
  ]);

  return { current, next, remainingSeconds, period, progress };
}

export function formatTotpCode(code: string): string {
  if (!code) return '------';
  if (code.length === 6) {
    return `${code.slice(0, 3)} ${code.slice(3)}`;
  }
  if (code.length === 8) {
    return `${code.slice(0, 4)} ${code.slice(4)}`;
  }
  if (code.length === 7) {
    return `${code.slice(0, 4)} ${code.slice(4)}`;
  }
  return code;
}

export interface ParsedOtpAuthUri {
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: 6 | 7 | 8;
  period: number;
  suggestedCategory: AccountCategory;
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

export function parseOtpAuthUri(rawUri: string): ParsedOtpAuthUri {
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('otpauth://')) {
    throw new Error('URI must start with otpauth://');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid otpauth URI format.');
  }

  if (parsed.protocol !== 'otpauth:') {
    throw new Error('Only otpauth:// links are supported.');
  }
  if (parsed.hostname.toLowerCase() !== 'totp') {
    throw new Error('Only time-based (TOTP) accounts are supported.');
  }

  const secretRaw = parsed.searchParams.get('secret') || '';
  const secret = normalizeBase32Secret(secretRaw);
  if (!isValidBase32Secret(secret)) {
    throw new Error('No valid Base32 secret key found in this URI.');
  }

  const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  let labelIssuer = '';
  let accountName = rawLabel;
  if (rawLabel.includes(':')) {
    const colonIdx = rawLabel.indexOf(':');
    labelIssuer = rawLabel.slice(0, colonIdx).trim();
    accountName = rawLabel.slice(colonIdx + 1).trim();
  }

  const issuer = (parsed.searchParams.get('issuer') || labelIssuer || 'Account').trim().slice(0, 64);
  const cleanAccountName = (accountName || 'Default').trim().slice(0, 120);

  const algParam = (parsed.searchParams.get('algorithm') || 'SHA1').toUpperCase();
  const algorithm: TotpAlgorithm =
    algParam === 'SHA256' || algParam === 'SHA-256'
      ? 'SHA256'
      : algParam === 'SHA512' || algParam === 'SHA-512'
        ? 'SHA512'
        : 'SHA1';

  const digitsParam = Number(parsed.searchParams.get('digits') || '6');
  const digits: 6 | 7 | 8 = digitsParam === 8 ? 8 : digitsParam === 7 ? 7 : 6;

  const periodParam = Number(parsed.searchParams.get('period') || '30');
  const period =
    Number.isFinite(periodParam) && periodParam >= 15 && periodParam <= 120
      ? Math.round(periodParam)
      : 30;

  return {
    issuer,
    accountName: cleanAccountName,
    secret,
    algorithm,
    digits,
    period,
    suggestedCategory: guessCategory(issuer),
  };
}
