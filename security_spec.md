# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Strict Ownership (`/userProgress/{userId}` & `/userAccounts/{userId}`)**: A document can only be created or updated by the verified user whose `request.auth.uid == userId` and `data.userId == request.auth.uid` (or updated by a verified Administrator while still passing schema validation).
2. **PII Isolation (`/userAccounts/{userId}`)**: User email addresses are isolated in `/userAccounts/{userId}` (separate from `/userProgress/{userId}`). `get` access is restricted strictly to the document owner (`request.auth.uid == userId`) or `isAdmin()`. `list` access is restricted strictly to the verified bootstrapped administrator (`request.auth.token.email_verified == true && request.auth.token.email == 'akimovzont@gmail.com'`) and evaluates `existing().userId is string`.
3. **Email Anti-Spoofing**: On `/userAccounts/{userId}`, `data.email` must strictly equal `request.auth.token.email` when written by the owner, and `request.auth.token.email_verified == true` is required for all writes and admin checks.
4. **Strict Key & Volumetric Boundaries**:
   - `userId`: string, length `1..128`, regex `^[a-zA-Z0-9_\-]+$`, immutable across updates.
   - `email` (in `UserAccount`): string, length `3..254`.
   - `displayName`: string, length `1..100`.
   - `authProvider` (in `UserAccount`): string, length `1..50`.
   - `questionsProgress`: native Firestore `map` with `.size() <= 500`.
   - `ticketsProgress`: native Firestore `map` with `.size() <= 30`.
   - `solvedCount`, `mistakesCount`, `bookmarkedCount`: `int` within `0..500`.
   - `passedTicketsCount`: `int` within `0..25`.
   - `createdAt`: server timestamp (`request.time`) on creation, strictly immutable on update (`incoming().createdAt == existing().createdAt`).
   - `updatedAt`: server timestamp (`request.time`) on creation and update.

## 2. The "Dirty Dozen" Payloads

1. **Payload 1 — Unauthenticated Write**:
   `auth = null`, attempting `create` on `/userAccounts/user_123`. -> `PERMISSION_DENIED`
2. **Payload 2 — Cross-User Identity Spoofing (Path Mismatch)**:
   `auth.uid = "attacker_1"`, attempting `create` on `/userAccounts/victim_2` with `userId: "victim_2"`. -> `PERMISSION_DENIED`
3. **Payload 3 — Payload UID Spoofing**:
   `auth.uid = "attacker_1"`, attempting `create` on `/userAccounts/attacker_1` with `userId: "victim_2"`. -> `PERMISSION_DENIED`
4. **Payload 4 — Unverified Email Write / Admin Spoof**:
   `auth.uid = "attacker_1"`, `auth.token.email = "akimovzont@gmail.com"`, `auth.token.email_verified = false`, attempting `list` or `create` on `/userAccounts`. -> `PERMISSION_DENIED`
5. **Payload 5 — Shadow / Ghost Field Injection**:
   Valid `UserAccount` payload plus `"isAdmin": true` or `"role": "admin"`. -> `PERMISSION_DENIED` (blocked by `keys().hasOnly(...)`)
6. **Payload 6 — ID Poisoning (Oversized / Malformed Path Variable)**:
   Document ID containing special characters or > 128 chars (`/userAccounts/bad$id!`). -> `PERMISSION_DENIED` (blocked by `isValidId(userId)`)
7. **Payload 7 — DisplayName / Email Overflow Attack (Denial of Wallet)**:
   `displayName` with 5,000 characters (`> 100`) or `email` with 1,000 characters (`> 254`). -> `PERMISSION_DENIED`
8. **Payload 8 — Map Volumetric Exhaustion**:
   `questionsProgress` map with 1,000 keys (`> 500`) or non-map type (`"questionsProgress": "string"`). -> `PERMISSION_DENIED`
9. **Payload 9 — Counter Out-of-Bounds / Type Poisoning**:
   `solvedCount: 999999` or `solvedCount: "417"` (string instead of int). -> `PERMISSION_DENIED`
10. **Payload 10 — Forged Client Timestamp (`createdAt` / `updatedAt`)**:
    `createdAt` set to a past or future timestamp (`!= request.time`). -> `PERMISSION_DENIED`
11. **Payload 11 — Immutable Field Tampering on Update**:
    Updating `createdAt` or `userId` on an existing `/userAccounts/user_123` document. -> `PERMISSION_DENIED`
12. **Payload 12 — Non-Admin Collection Listing / PII Scraping**:
    Authenticated non-admin user (`email != "akimovzont@gmail.com"`) executing a `list` or cross-user `get` query on `/userAccounts`. -> `PERMISSION_DENIED`
