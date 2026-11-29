# Security Specification & Hardening Audit (FJ Cameroun)

## 1. Data Invariants
1. **PII Isolation**: User emails and phone numbers in `/users/{userId}`, `/serviceRequests/{requestId}`, `/orders/{orderId}`, and `/quotes/{quoteId}` are never publicly readable or listable. Only the owner (or assigned technician for `/serviceRequests`) or an admin can read them.
2. **Identity Integrity**: Every document creation binds `uid` / `clientUid` / `authorUid` / `followerUid` / `buyerUid` strictly to `request.auth.uid`, and verifies `request.auth.token.email_verified == true`.
3. **Self-Assigned Privilege Prevention**: Regular users cannot set `verified: true` on `/technicians/{techId}` on create or update; `verified` defaults to `false` for self-registered technicians and may only be modified by an admin.
4. **Immutable Ownership & Timestamps**: `createdAt` must equal `request.time` on create and remain unchanged on update. `updatedAt` must equal `request.time` on create and update. Owner UIDs are immutable.
5. **Terminal State Locking**: Once a `ServiceRequest`, `BoutiqueOrder`, or `CompanyQuote` reaches a terminal status (`completed`, `cancelled`, `delivered`, `closed`), no further non-admin updates are allowed.
6. **Path & Payload Bounds**: Every document ID matches `^[a-zA-Z0-9_\\-]+$` (max 128 chars), every string has explicit `.size()` bounds, and arrays (`itemTitles`) are strictly bounded (`size() >= 1 && size() <= 20`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Technician Create**: `{ ..., verified: true, isAdmin: true }` -> Rejected (`hasOnly` + `verified == false`).
2. **Identity Spoofing on ServiceRequest**: `{ clientUid: "victim_uid", ... }` -> Rejected (`incoming().clientUid == request.auth.uid`).
3. **Unverified Email Write**: Authenticated user with `email_verified: false` creating a story -> Rejected (`isVerifiedUser()`).
4. **Blanket List Scrape on ServiceRequests**: Unfiltered `getDocs(collection(db, 'serviceRequests'))` -> Rejected (`allow list` enforces `resource.data.clientUid == request.auth.uid || resource.data.technicianUid == request.auth.uid`).
5. **PII Cross-Read on Users**: Reading `/users/otherUser` -> Rejected (`isOwner(userId)`).
6. **Path ID Poisoning**: Creating `/stories/` + 1500-char ID -> Rejected (`isValidId(storyId)`).
7. **Terminal State Re-opening**: Updating a `completed` ServiceRequest back to `pending` -> Rejected (terminal state lock).
8. **Timestamp Forgery**: Setting `createdAt` to a past timestamp instead of `request.time` -> Rejected (`incoming().createdAt == request.time`).
9. **Unbounded Array Flood on Order**: `itemTitles` with 500 elements or non-string first element -> Rejected (`size() <= 20 && itemTitles[0] is string`).
10. **Owner Mutation on Update**: Changing `clientUid` during a ServiceRequest update -> Rejected (`affectedKeys().hasOnly(...)` + `incoming().clientUid == existing().clientUid`).
11. **Technician Rating Tampering**: Technician updating their own `rating` to `5.0` and `reviewCount` to `999` -> Rejected (`affectedKeys().hasOnly(...)` excludes `rating`, `reviewCount`, `verified`).
12. **Unauthenticated Write**: Creating a review or order while signed out -> Rejected (`isSignedIn()`).
13. **Notification Cross-Read / Forged Sender**: Reading another user's `/notifications/{id}` or creating a notification with `senderUid != request.auth.uid`, `read == true`, or orphaned `relatedId` -> Rejected (`recipientUid == request.auth.uid`, `senderUid == request.auth.uid`, `read == false`, `existsAfter` check).
14. **Notification Content Tampering on Update**: Modifying `title`, `body`, `type`, or `senderUid` while marking a notification as read -> Rejected (`affectedKeys().hasOnly(['read'])` + immutable checks).
15. **Unsafe URI Scheme Injection**: Storing `javascript:`, `data:`, or arbitrary non-HTTPS URLs in avatar, logo, thumbnail, or media arrays -> Rejected (`isSafeMediaUrl()` enforces `''`, `/api/media/...`, or `https://`).
16. **Duplicate Follow / Like Inflation & Orphaned Products**: Creating `follows` or `videoLikes` with arbitrary doc IDs, self-follows, self-reviews, self-messages, or `boutiqueItems` attached to another merchant's shop -> Rejected (deterministic composite IDs + parent `exists`/`get` ownership checks).
17. **Exclusive Admin & Usage Telemetry Isolation**: Non-admin user listing `/userUsage` or `/users`, spoofing `fotsojunior756@gmail.com` with `email_verified: false`, or decrementing `totalSeconds` on `/userUsage/{uid}` -> Rejected (`isAdmin()` requires `email_verified == true` and `email.lower() == 'fotsojunior756@gmail.com'`; `userUsage` enforces monotonic `totalSeconds >= existing().totalSeconds` and `request.time` timestamps).
