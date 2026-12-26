export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export type AccountCategory = 'Personal' | 'Work' | 'Finance' | 'Developer' | 'Social' | 'Other';

export const ACCOUNT_CATEGORIES: AccountCategory[] = [
  'Personal',
  'Work',
  'Finance',
  'Developer',
  'Social',
  'Other',
];

export const CATEGORY_LABELS_BN: Record<AccountCategory | 'All' | 'Pinned', string> = {
  All: 'All',
  Pinned: 'Pinned',
  Personal: 'Personal',
  Work: 'Work',
  Finance: 'Finance',
  Developer: 'Developer',
  Social: 'Social',
  Other: 'Other',
};

export interface RecoveryCodeEntry {
  id: string;
  code: string;
  used: boolean;
}

export interface TotpAccount {
  id: string;
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: 6 | 7 | 8;
  period: number;
  category: AccountCategory;
  pinned: boolean;
  notes: string;
  recoveryCodes: RecoveryCodeEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface SecuritySettings {
  autoLockMinutes: 0 | 1 | 2 | 5 | 15;
  lockOnTabHide: boolean;
  clipboardClearSeconds: 0 | 15 | 30 | 60;
  maskCodesByDefault: boolean;
  maxFailedAttemptsBeforeWipe: 0 | 10 | 15 | 20;
  showNextCodePreview: boolean;
}

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  autoLockMinutes: 2,
  lockOnTabHide: true,
  clipboardClearSeconds: 30,
  maskCodesByDefault: false,
  maxFailedAttemptsBeforeWipe: 0,
  showNextCodePreview: true,
};

export interface VaultPayload {
  schemaVersion: 1;
  ownerLabel: string;
  accounts: TotpAccount[];
  settings: SecuritySettings;
  createdAt: string;
  updatedAt: string;
  lastBackupAt?: string;
  recoveryKeyCreatedAt?: string;
}

export interface KeyWrapBlock {
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  wrappedKey: string;
}

export interface EncryptedVaultEnvelopeV1 {
  format: 'ciphervault-e2ee';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  iv: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

export interface EncryptedVaultEnvelopeV2 {
  format: 'ciphervault-e2ee';
  version: 2;
  cipher: 'AES-256-GCM';
  passwordWrap: KeyWrapBlock;
  recoveryWrap: KeyWrapBlock;
  iv: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

export type EncryptedVaultEnvelope = EncryptedVaultEnvelopeV1 | EncryptedVaultEnvelopeV2;

export interface LockoutState {
  failedAttempts: number;
  lockoutUntil: number | null;
  lastFailedAt: number | null;
}

export type ActiveView = 'accounts' | 'backups' | 'security';
export type SortOrder = 'pinned' | 'alpha' | 'recent';
