# CipherVault Firestore Security Specification

## 1. Data Invariants
1. A `/users/{userId}` document may only be read, created, updated, or deleted by the authenticated user whose `request.auth.uid == userId`. Collection listing is forbidden.
2. All writes require `request.auth.token.email_verified == true`.
3. A `/users/{userId}/vaults/{vaultId}` document may only exist when the parent `/users/{userId}` document exists (`exists()` check on create).
4. `vaultId` is restricted to `'primary'` (and always validated with `isValidId`).
5. `ownerId` and `uid` must match `request.auth.uid` on create and remain strictly immutable on update.
6. `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on both create and update.
7. Only strict schema keys are allowed (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update). No shadow/ghost fields are allowed.
8. Cloud vault envelopes only accept v2 dual-wrapped `ciphervault-e2ee` / `AES-256-GCM` structures with bounded string lengths (`ciphertext <= 850000`) and safe PBKDF2 iteration ranges (`100000..2000000`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Read (PII Leak)**: User A calls `get /users/userB`. Expected: `PERMISSION_DENIED`.
2. **Collection Enumeration**: User A calls `list /users`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Write**: User with `email_verified: false` calls `create /users/uid1`. Expected: `PERMISSION_DENIED`.
4. **UID Spoofing on Create**: User A writes `/users/userA` with `{ uid: "userB", ... }`. Expected: `PERMISSION_DENIED`.
5. **Shadow/Ghost Field on User Create**: User A writes `/users/userA` adding `{ isAdmin: true, role: "owner" }`. Expected: `PERMISSION_DENIED`.
6. **Immutable Field Tampering**: User A updates `/users/userA` changing `uid` or `createdAt`. Expected: `PERMISSION_DENIED`.
7. **Orphaned Vault Write**: User A creates `/users/userA/vaults/primary` before `/users/userA` exists. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning**: User A creates `/users/userA/vaults/` + 200-char string or non-`primary` ID. Expected: `PERMISSION_DENIED`.
9. **Owner Spoofing on Vault**: User A writes `/users/userA/vaults/primary` with `{ ownerId: "userB", ... }`. Expected: `PERMISSION_DENIED`.
10. **Fake Timestamp**: User A writes `/users/userA/vaults/primary` with client-supplied `updatedAt` != `request.time`. Expected: `PERMISSION_DENIED`.
11. **Value Poisoning (Oversized Ciphertext)**: User A writes `ciphertext` > 850,000 bytes or wrong `version: 1`. Expected: `PERMISSION_DENIED`.
12. **Vault Shadow Update**: User A updates `/users/userA/vaults/primary` adding `{ debugSecret: "x" }` or changing `passwordWrap` with invalid `iterations: 10`. Expected: `PERMISSION_DENIED`.
