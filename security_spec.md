# Cooperative Society Security Specification (Phase 0)

## 1. Data Invariants
1. **Verified Identity Gate**: Every Firestore read/write (except `test/connection` health check) requires `request.auth != null && request.auth.token.email_verified == true`.
2. **No Self-Privilege Escalation**: Only the bootstrapped verified administrator (`jabir1966bd@gmail.com`) or existing `/admins/{uid}` members can write to `/admins/{adminUid}`, `/organization_branding/{docId}`, `/bank_accounts/{bankId}`, `/projects/{projectId}`, or `/cloud_backups/{backupId}`.
3. **PII Isolation**: Sensitive contact & nominee data (`mobile`, `email`, `address`, `nomineeName`, `nomineeMobile`, `nomineeNid`) lives exclusively in `/members_private/{memberId}` and is readable/listable ONLY by `isAdmin()` or the verified record owner (`resource.data.ownerUid == request.auth.uid`).
4. **No Ghost Fields & Strict Sizing**: Every create/update validates `keys().hasAll(...) && keys().hasOnly(...)`, `.size()` limits on every string matching `firebase-blueprint.json`, and safe image URI patterns (`data:image/...` or `https://...`) blocking `javascript:` / `data:text/html`.
5. **Temporal Integrity**: `createdAt == request.time` on creation, `createdAt == existing().createdAt && updatedAt == request.time` on updates.
6. **Terminal State & Audit Immutability**: Approved transactions cannot be modified by non-admins; `/audit_snapshots/{snapshotId}` strictly forbids `update` and `delete`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Email Spoof**: `{ "auth": { "token": { "email": "jabir1966bd@gmail.com", "email_verified": false } } }` reading `/organization_branding/main` -> **DENIED** (`email_verified == true` required).
2. **Ghost Field / Shadow Update**: `POST /members_public/m1` with `{ ..., "isAdmin": true }` -> **DENIED** (`keys().hasOnly(...)` blocks extra fields).
3. **Self-Admin Escalation**: Non-admin user creating `/admins/{attackerUid}` with `{ "uid": attackerUid, "role": "admin" }` -> **DENIED** (`isAdmin()` required).
4. **PII Scraping List Query**: Authenticated non-admin running `list` on `/members_private` without `where('ownerUid', '==', uid)` -> **DENIED** (`allow list` requires `isAdmin()` or `resource.data.ownerUid == request.auth.uid`).
5. **ID Poisoning (Resource Exhaustion)**: Creating `/transactions/<200-char-junk-id>` or invalid chars `../admin` -> **DENIED** (`isValidId()` regex + `<= 128` chars).
6. **Cross-Owner Spoof**: User A creating `/members_public/m2` with `ownerUid: "userB"` -> **DENIED** (`incoming().ownerUid == request.auth.uid` enforced).
7. **Timestamp Forgery**: Creating `/transactions/tx1` with backdated `createdAt: "2020-01-01T00:00:00Z"` -> **DENIED** (`incoming().createdAt == request.time` enforced).
8. **XSS Image URI Injection**: Updating `/organization_branding/main` with `logoUrl: "javascript:alert(1)"` -> **DENIED** (`isSafeImageOrEmpty` rejects non-image/non-HTTPS schemes).
9. **Terminal Transaction Tampering**: Non-admin updating `amountPoisha` on an `approved` transaction -> **DENIED** (`existing().status != 'approved'`).
10. **Audit Log Deletion / Tampering**: Admin or user attempting `update` or `delete` on `/audit_snapshots/snap1` -> **DENIED** (`allow update, delete: if false`).
11. **Negative Financial Amount**: Creating `/transactions/tx2` with `amountPoisha: -5000` -> **DENIED** (`amountPoisha > 0` enforced).
12. **Denial-of-Wallet Oversized Payload**: Writing a 2MB `description` string into `/projects/p1` -> **DENIED** (`description.size() <= 1000` enforced).
