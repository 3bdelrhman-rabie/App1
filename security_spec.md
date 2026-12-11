# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Strict Single-Tenant Owner Isolation**: Every document lives under `/shops/{ownerUid}` or its subcollections. Only an authenticated user with `request.auth.token.email_verified == true` and `request.auth.uid == ownerUid` may read or write.
2. **Parent Existence & Ownership (Master Gate)**: All subcollection writes (`records`, `payments`, `expenses`, `media`, `customLists`, `listFields`, `listItems`, `staff`, `partners`, `recurringTemplates`, `distributions`, `handovers`, `auditEvents`) verify `exists(/databases/$(database)/documents/shops/$(ownerUid))` or atomic `existsAfter(...)` during initial shop creation batch, and enforce `incoming().ownerUid == request.auth.uid`.
3. **Path Variable & Payload Size Hardening**: Every document ID path variable matches `^[a-zA-Z0-9_\-]+$` (`1..128` chars), every string has an explicit `.size()` bound, and every array has an explicit `.size() <= MAX` bound plus element type check.
4. **No Blob Storage in Firestore**: `media` documents store metadata and `driveFileId` only; binary `localDataUrl` or `thumbnailDataUrl` keys are rejected by `hasOnly(...)`.
5. **Immutable Audit & Terminal State Locking**:
   - `auditEvents` are append-only (`allow update, delete: if false`).
   - `distributions` with `status == 'VOIDED'` cannot be modified further.
   - `handovers` with `revertedAt != null` cannot be modified further.
   - `ownerUid`, `uuid`, and `createdAt` are immutable across updates.
6. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
7. **Query Enforcer**: All `allow list` rules explicitly require `isOwner(ownerUid) && resource.data.ownerUid == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Cross-Tenant Read/Write**: User B (`uid_b`) tries `get` or `set` on `/shops/uid_a/records/rec-1`.
2. **Unverified Email Spoofing**: User A with `email_verified: false` tries to create `/shops/uid_a`.
3. **OwnerUid Spoofing**: User A creates `/shops/uid_a/records/rec-1` with `ownerUid: "uid_b"`.
4. **Shadow / Ghost Field Injection**: User A creates or updates a `ServiceRecordDoc` including an unknown key `isVerified: true` or `localDataUrl: "data:..."`.
5. **ID Poisoning**: User A writes to `/shops/uid_a/records/bad..id$with/chars` or a 200-char document ID.
6. **Denial-of-Wallet String Overflow**: User A writes a `customerName` of 5,000 characters (exceeds `maxLength: 200`).
7. **Unbounded Array Injection**: User A writes `lineItems` with 51 items (exceeds max 50) or `lineItems: ["not-a-map"]`.
8. **Fake Server Timestamp**: User A creates a record with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. **Immutable Field Mutation**: User A updates a record attempting to change `createdAt` or `uuid` or `ownerUid`.
10. **Terminal State Violation**: User A updates a `VOIDED` distribution back to `ACTIVE`.
11. **Audit Log Tampering**: User A attempts `update` or `delete` on `/shops/uid_a/auditEvents/aud-1`.
12. **Blanket Unscoped List Query**: User A runs a collection query without `where('ownerUid', '==', uid)` or User B runs a list query against `/shops/uid_a/records`.
