import { isValidEnvelope } from './crypto';
import type { EncryptedVaultEnvelope, LockoutState } from '../types/vault';

const VAULT_STORAGE_KEY = 'ciphervault_envelope_v1';
const LOCKOUT_STORAGE_KEY = 'ciphervault_lockout_v1';
const THEME_STORAGE_KEY = 'ciphervault_theme_v1';
const WIPE_THRESHOLD_KEY = 'ciphervault_wipe_threshold_v1';

export function loadStoredEnvelope(): EncryptedVaultEnvelope | null {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidEnvelope(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredEnvelope(envelope: EncryptedVaultEnvelope): void {
  localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(envelope));
}

export function clearVaultStorage(): void {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  localStorage.removeItem(LOCKOUT_STORAGE_KEY);
  localStorage.removeItem(WIPE_THRESHOLD_KEY);
}

export function loadWipeThreshold(): number {
  try {
    const raw = localStorage.getItem(WIPE_THRESHOLD_KEY);
    const num = Number(raw);
    if (num === 10 || num === 15 || num === 20) return num;
    return 0;
  } catch {
    return 0;
  }
}

export function saveWipeThreshold(threshold: number): void {
  try {
    if (threshold === 10 || threshold === 15 || threshold === 20) {
      localStorage.setItem(WIPE_THRESHOLD_KEY, String(threshold));
    } else {
      localStorage.removeItem(WIPE_THRESHOLD_KEY);
    }
  } catch {
    // Ignore preference storage errors
  }
}

export function loadLockoutState(): LockoutState {
  try {
    const raw = localStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) {
      return { failedAttempts: 0, lockoutUntil: null, lastFailedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    return {
      failedAttempts:
        typeof parsed.failedAttempts === 'number' && parsed.failedAttempts >= 0
          ? Math.floor(parsed.failedAttempts)
          : 0,
      lockoutUntil:
        typeof parsed.lockoutUntil === 'number' && Number.isFinite(parsed.lockoutUntil)
          ? parsed.lockoutUntil
          : null,
      lastFailedAt:
        typeof parsed.lastFailedAt === 'number' && Number.isFinite(parsed.lastFailedAt)
          ? parsed.lastFailedAt
          : null,
    };
  } catch {
    return { failedAttempts: 0, lockoutUntil: null, lastFailedAt: null };
  }
}

export function saveLockoutState(state: LockoutState): void {
  try {
    localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota failures on lockout metadata
  }
}

export function resetLockoutState(): void {
  localStorage.removeItem(LOCKOUT_STORAGE_KEY);
}

export function loadThemePreference(): 'dark' | 'light' {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function saveThemePreference(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore preference storage errors
  }
}
