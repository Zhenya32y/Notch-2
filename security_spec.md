# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Strict Ownership (`/userProgress/{userId}`, `/userAccounts/{userId}`, `/supportTickets/{ticketId}`)**: A document can only be created by the verified user whose `request.auth.uid == data.userId`.
2. **PII Isolation (`/userAccounts/{userId}` & `/supportTickets/{ticketId}`)**: User email addresses and support contacts are isolated so `get` and `list` access is restricted strictly to the document owner (`request.auth.uid == userId`) or `isAdmin()` / `isBootstrappedAdmin()`.
3. **Support Ticket State Integrity (`/supportTickets/{ticketId}`)**:
   - On creation by a verified user: `status` must be `'open'` and `adminReply` must be `''`.
   - On update: only an Administrator (`isAdmin()`) can modify `status` (`'open'` or `'resolved'`), `adminReply` (`<= 1500` chars), and `updatedAt` (`== request.time`), while `ticketId`, `userId`, and `createdAt` remain strictly immutable.
4. **Strict Key & Volumetric Boundaries**:
   - `userId`, `ticketId`: string, length `1..128`, regex `^[a-zA-Z0-9_\-]+$`, immutable across updates.
   - `email` (in `UserAccount`): string, length `3..254`.
   - `displayName`: string, length `1..100`.
   - `contactInfo`: string, length `1..200`.
   - `message`: string, length `1..1500`.
   - `adminReply`: string, length `0..1500`.
   - `questionsProgress`: native Firestore `map` with `.size() <= 500`.
   - `ticketsProgress`: native Firestore `map` with `.size() <= 30`.
   - `solvedCount`, `mistakesCount`, `bookmarkedCount`: `int` within `0..500`.
   - `passedTicketsCount`: `int` within `0..25`.
   - `createdAt`: server timestamp (`request.time`) on creation, strictly immutable on update (`incoming().createdAt == existing().createdAt`).
   - `updatedAt`: server timestamp (`request.time`) on creation and update.

## 2. The "Dirty Dozen" Payloads

1. **Payload 1 — Unauthenticated Write**:
   `auth = null`, attempting `create` on `/userAccounts/user_123` or `/supportTickets/t_1`. -> `PERMISSION_DENIED`
2. **Payload 2 — Cross-User Identity Spoofing (Path Mismatch)**:
   `auth.uid = "attacker_1"`, attempting `create` on `/userAccounts/victim_2` with `userId: "victim_2"`. -> `PERMISSION_DENIED`
3. **Payload 3 — Payload UID Spoofing**:
   `auth.uid = "attacker_1"`, attempting `create` on `/supportTickets/t_1` with `userId: "victim_2"`. -> `PERMISSION_DENIED`
4. **Payload 4 — Unverified Email Write / Admin Spoof**:
   `auth.uid = "attacker_1"`, `auth.token.email = "akimovzont@gmail.com"`, `auth.token.email_verified = false`, attempting `list` or `create` on `/userAccounts` or `/supportTickets`. -> `PERMISSION_DENIED`
5. **Payload 5 — Shadow / Ghost Field Injection**:
   Valid `UserAccount` or `SupportTicket` payload plus `"isAdmin": true`. -> `PERMISSION_DENIED` (blocked by `keys().hasOnly(...)`)
6. **Payload 6 — ID Poisoning (Oversized / Malformed Path Variable)**:
   Document ID containing special characters or > 128 chars (`/supportTickets/bad$id!`). -> `PERMISSION_DENIED` (blocked by `isValidId(ticketId)`)
7. **Payload 7 — Message / DisplayName Overflow Attack (Denial of Wallet)**:
   `message` with 10,000 characters (`> 1500`) or `displayName` with 5,000 characters (`> 100`). -> `PERMISSION_DENIED`
8. **Payload 8 — Map Volumetric Exhaustion**:
   `questionsProgress` map with 1,000 keys (`> 500`) or non-map type. -> `PERMISSION_DENIED`
9. **Payload 9 — Counter Out-of-Bounds / Type Poisoning**:
   `solvedCount: 999999` or `solvedCount: "417"` (string instead of int). -> `PERMISSION_DENIED`
10. **Payload 10 — Forged Client Timestamp (`createdAt` / `updatedAt`)**:
    `createdAt` set to a past or future timestamp (`!= request.time`). -> `PERMISSION_DENIED`
11. **Payload 11 — Non-Admin Support Ticket Reply Spoofing**:
    Regular user attempting to `update` `adminReply` or `status` on `/supportTickets/t_1`. -> `PERMISSION_DENIED`
12. **Payload 12 — Non-Admin Collection Listing / PII Scraping**:
    Authenticated non-admin user executing an unfiltered `list` or cross-user `get` query on `/userAccounts` or `/supportTickets`. -> `PERMISSION_DENIED`
