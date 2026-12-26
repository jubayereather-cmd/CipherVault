import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { EncryptedVaultEnvelopeV2, KeyWrapBlock } from '../types/vault';
import { OperationType, db, handleFirestoreError } from './firebase';

const MAX_CIPHERTEXT_LEN = 850_000;
const MAX_EMAIL_LEN = 254;
const MAX_NAME_LEN = 120;
const MAX_PHOTO_LEN = 512;
const MAX_ISO_LEN = 40;
const VAULT_DOC_ID = 'primary';

export interface CloudVaultRecord {
  envelope: EncryptedVaultEnvelopeV2;
  accountCount: number;
  clientUpdatedAt: string;
}

function clampString(val: string | null | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function sanitizeWrapBlock(block: KeyWrapBlock): KeyWrapBlock {
  return {
    kdf: 'PBKDF2-SHA256',
    iterations: Math.min(2_000_000, Math.max(100_000, Math.round(block.iterations))),
    salt: block.salt.slice(0, 128),
    iv: block.iv.slice(0, 64),
    wrappedKey: block.wrappedKey.slice(0, 256),
  };
}

export async function upsertUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const email = clampString(user.email, MAX_EMAIL_LEN);
  const displayName = clampString(user.displayName, MAX_NAME_LEN);
  const photoURL = clampString(user.photoURL, MAX_PHOTO_LEN);

  if (!email || email.length < 3) {
    throw new Error('Google account email is required to enable cloud sync.');
  }

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (!exists) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email,
        displayName,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function fetchCloudVault(uid: string): Promise<CloudVaultRecord | null> {
  const path = `users/${uid}/vaults/${VAULT_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'vaults', VAULT_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      data.format !== 'ciphervault-e2ee' ||
      data.version !== 2 ||
      data.cipher !== 'AES-256-GCM' ||
      typeof data.ciphertext !== 'string' ||
      typeof data.iv !== 'string' ||
      !data.passwordWrap ||
      !data.recoveryWrap
    ) {
      return null;
    }

    const clientUpdatedAt =
      typeof data.clientUpdatedAt === 'string' && data.clientUpdatedAt.length >= 10
        ? data.clientUpdatedAt
        : new Date().toISOString();

    const envelope: EncryptedVaultEnvelopeV2 = {
      format: 'ciphervault-e2ee',
      version: 2,
      cipher: 'AES-256-GCM',
      passwordWrap: data.passwordWrap as KeyWrapBlock,
      recoveryWrap: data.recoveryWrap as KeyWrapBlock,
      iv: data.iv,
      ciphertext: data.ciphertext,
      createdAt: clientUpdatedAt,
      updatedAt: clientUpdatedAt,
    };

    return {
      envelope,
      accountCount: typeof data.accountCount === 'number' ? data.accountCount : 0,
      clientUpdatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function pushCloudVault(
  user: User,
  envelope: EncryptedVaultEnvelopeV2,
  accountCount: number
): Promise<string> {
  if (envelope.ciphertext.length > MAX_CIPHERTEXT_LEN) {
    throw new Error('Encrypted vault exceeds cloud storage limit (850 KB).');
  }
  if (accountCount < 0 || accountCount > 2000) {
    throw new Error('Account count exceeds supported cloud sync limit (2,000).');
  }

  // Ensure parent user document exists first (satisfies Master Gate rule)
  await upsertUserProfile(user);

  const path = `users/${user.uid}/vaults/${VAULT_DOC_ID}`;
  const ref = doc(db, 'users', user.uid, 'vaults', VAULT_DOC_ID);
  const safeClientUpdatedAt = clampString(
    envelope.updatedAt || new Date().toISOString(),
    MAX_ISO_LEN
  );
  const passwordWrap = sanitizeWrapBlock(envelope.passwordWrap);
  const recoveryWrap = sanitizeWrapBlock(envelope.recoveryWrap);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (!exists) {
      await setDoc(ref, {
        ownerId: user.uid,
        format: 'ciphervault-e2ee',
        version: 2,
        cipher: 'AES-256-GCM',
        passwordWrap,
        recoveryWrap,
        iv: envelope.iv.slice(0, 64),
        ciphertext: envelope.ciphertext,
        accountCount: Math.round(accountCount),
        clientUpdatedAt: safeClientUpdatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        passwordWrap,
        recoveryWrap,
        iv: envelope.iv.slice(0, 64),
        ciphertext: envelope.ciphertext,
        accountCount: Math.round(accountCount),
        clientUpdatedAt: safeClientUpdatedAt,
        updatedAt: serverTimestamp(),
      });
    }
    return safeClientUpdatedAt;
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudVault(uid: string): Promise<void> {
  const path = `users/${uid}/vaults/${VAULT_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'vaults', VAULT_DOC_ID);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
