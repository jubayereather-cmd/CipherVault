export interface AdversarialTestCase {
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    name: '1. Cross-user PII read',
    operation: 'get',
    path: 'users/userB',
    auth: { uid: 'userA', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Users collection enumeration',
    operation: 'list',
    path: 'users',
    auth: { uid: 'userA', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unverified email write',
    operation: 'create',
    path: 'users/uid1',
    auth: { uid: 'uid1', emailVerified: false },
    payload: {
      uid: 'uid1',
      email: 'unverified@example.com',
      displayName: 'Test',
      photoURL: '',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. UID spoofing on profile create',
    operation: 'create',
    path: 'users/userA',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      uid: 'userB',
      email: 'a@example.com',
      displayName: 'Spoof',
      photoURL: '',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Shadow field injection on profile create',
    operation: 'create',
    path: 'users/userA',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      uid: 'userA',
      email: 'a@example.com',
      displayName: 'Alice',
      photoURL: '',
      isAdmin: true,
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Immutable field tampering on profile update',
    operation: 'update',
    path: 'users/userA',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      uid: 'userOther',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Orphaned vault write without parent user doc',
    operation: 'create',
    path: 'users/orphan/vaults/primary',
    auth: { uid: 'orphan', emailVerified: true },
    payload: {
      ownerId: 'orphan',
      format: 'ciphervault-e2ee',
      version: 2,
      cipher: 'AES-256-GCM',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Vault ID poisoning',
    operation: 'create',
    path: `users/userA/vaults/${'x'.repeat(200)}`,
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Owner spoofing on vault create',
    operation: 'create',
    path: 'users/userA/vaults/primary',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userB',
      format: 'ciphervault-e2ee',
      version: 2,
      cipher: 'AES-256-GCM',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Fake client timestamp on vault create',
    operation: 'create',
    path: 'users/userA/vaults/primary',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      createdAt: '1999-01-01T00:00:00Z',
      updatedAt: '1999-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Value poisoning (legacy version or oversized ciphertext)',
    operation: 'create',
    path: 'users/userA/vaults/primary',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      format: 'ciphervault-e2ee',
      version: 1,
      cipher: 'AES-256-GCM',
      ciphertext: 'A'.repeat(900000),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Vault shadow field / weak PBKDF2 update',
    operation: 'update',
    path: 'users/userA/vaults/primary',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      debugSecret: 'leaked',
      passwordWrap: { kdf: 'PBKDF2-SHA256', iterations: 10 },
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
];
