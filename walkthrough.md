# Security Summary

**Reviewed Files**: 30
**Issues Resolved**: 14

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Media URL URI Validation | `firestore.rules` | 40 | Avatar, logo, thumbnail, and portfolio URLs only checked string length, allowing unsafe schemes such as `javascript:` or `data:`. | High | Fixed | Added `isSafeMediaUrl(url)` allowing only `''`, `/api/media/<id>.(webp\|jpg\|png\|webm\|mp4)`, or `https://` across all media fields and array items. |
| Unsafe Client URL Rendering | `src/lib/url.ts` | 7 | Components passed stored media URLs directly into `src` and `href` attributes without protocol validation. | High | Fixed | Added `sanitizeMediaUrl`, `enforceHttpsUrl`, and `buildMediaDownloadHref` and applied them across `App.tsx`, `BoutiqueView.tsx`, `VideosView.tsx`, `EntreprisesView.tsx`, `AccountView.tsx`, `Modals.tsx`, `StoryViewerModal.tsx`, `PhotoLightboxModal.tsx`, and `StoryAvatarVisual.tsx`. |
| Unbounded Follow & Like Document IDs | `firestore.rules` | 595 | `follows` and `videoLikes` creation allowed arbitrary document IDs and self-follows, letting a single account create duplicate documents to inflate follower or like counts. | Medium | Fixed | Enforced deterministic composite IDs (`followerUid + '_' + targetTechId` and `videoId + '_' + userUid`), blocked self-follows, and verified parent video existence on likes and comments. |
| Orphaned Shop Items & Video Counter Tampering | `firestore.rules` | 711 | `boutiqueItems` creation did not verify ownership of the target shop, and `videos` creation accepted arbitrary initial `viewsCount`/`sharesCount` values while updates used redundant `.get()` calls. | Medium | Fixed | Verified parent shop ownership via `exists` and `get`, forced initial `viewsCount`/`sharesCount` to `0`, and used membership checks (`'viewsCount' in existing()`) on counter increments. |
| Self-Targeted Requests, Reviews & Messages | `firestore.rules` | 542 | Users could submit service requests, reviews, or direct FJ messages targeting their own UID, or review nonexistent technician documents. | Medium | Fixed | Added `technicianUid != request.auth.uid`, `authorUid != technicianId` with technician existence check, and `recipientUid != request.auth.uid` in rules plus UI self-action guards. |
| File Content Spoofing on Upload | `server.ts` | 120 | Small-media direct uploads and non-transcoded chunk uploads trusted client-supplied `Content-Type` headers without checking file signatures. | High | Fixed | Added `hasValidMagicBytes` signature verification for WebP, JPEG, PNG, WebM, and MP4 on `/api/media/upload` and the `/api/media/upload/complete` fallback path. |
| Unbounded Upload & Transcode Concurrency | `server.ts` | 649 | In-memory upload sessions and background `ffmpeg` jobs had no per-user or global caps, allowing concurrent request floods to exhaust disk or CPU. | Medium | Fixed | Added `MAX_SESSIONS_PER_USER` (6), `MAX_TOTAL_SESSIONS` (60), `MAX_ACTIVE_JOBS_PER_USER` (6), finished-job TTL cleanup, and a periodic stale-file sweep interval. |
| Unhandled Async Route Rejections & Range Parsing | `server.ts` | 112 | Async Express 4 route handlers lacked rejection forwarding, stream errors were unhandled, and HTTP `Range` headers accepted malformed values or defaulted `/api/*` misses to HTML. | Medium | Fixed | Wrapped async handlers with `asyncHandler`, hardened `Range` regex parsing and stream cleanup, added `/api` 404 JSON fallback, and added a global JSON error handler. |
| Message Deletion Sync & Timer/ObjectURL Leaks | `src/App.tsx` | 675 | `fjMessages` merged snapshots monotonically so deleted messages remained in UI state, and `showToast` and media previews leaked timers/ObjectURLs on replacement or unmount. | Low | Fixed | Separated `sentMsgMap` and `recvMsgMap` cleared per snapshot, managed toast timers with `toastTimerRef`, and revoked ObjectURLs on unmount in all upload modals. |
| Missing HTTP->HTTPS Redirect & Security Headers | `server.ts` | 739 | Express served responses without `HSTS`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, or production `HTTP -> HTTPS` redirect, and allowed external `http://` image URLs without upgrading. | Medium | Fixed | Added production `301` HTTPS redirect via `X-Forwarded-Proto`, `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `enforceHttpsUrl()` on remote media URLs. |
| Unthrottled API Endpoints & Form Spam | `server.ts`, `src/lib/validation.ts` | 766 | Public and write forms had no anti-bot honeypot or cooldown, and `/api/*` endpoints lacked a sliding-window IP/path rate limiter. | Medium | Fixed | Added Express `/api` sliding-window rate limiter (`90 req / 60s` with `Retry-After`) plus `<HoneypotField />` and `checkFormAntiSpam()` cooldowns on all forms (booking, stories, reviews, chat, boutique, companies, videos, profile). |
| Missing Legal Disclosures & Consent-Gated Analytics | `src/components/LegalPages.tsx`, `src/lib/consentAnalytics.ts` | 1 | No `/confidentialite` or `/conditions-generales` pages existed, and user actions lacked a consent-checked audience measurement flow. | Medium | Fixed | Created `/confidentialite` & `/conditions-generales`, added non-intrusive `<CookieConsentBanner />`, and gated `POST /api/analytics/event` (zero PII, aggregate counts only) on explicit `'accepted'` consent. |
| Client-Side Form Validation Gaps | `src/lib/validation.ts` | 1 | Cameroon phone numbers, FCFA amounts, and text bounds relied only on basic HTML defaults or silent trimming. | Low | Fixed | Added `validateCameroonPhone`, `validateTextRange`, and `validatePositiveFcfa` with accessible inline `role="alert"` French error messages across all forms. |
| Transitive Dependency Advisory (`@grpc/grpc-js`) | `package.json` | 17 | `firebase@13.4.0` depends transitively on `@grpc/grpc-js@1.9.16`, which carries two moderate/low advisories in package audits while already on the latest `firebase` release. | Low | Needs Follow-Up | Browser runtime uses Web/REST Firestore transport and `server.ts` uses `fetch` against Identity Toolkit REST rather than Node gRPC; monitor upcoming `firebase` minor updates. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Media Endpoint Authentication | `server.ts` | Upload routes (`POST /api/media/upload`, `/init`, `/chunk`, `/complete`, and `GET /status/:jobId`) enforce Firebase ID token verification via `requireFirebaseAuth` and verify session/job ownership (`uid === req.authUid`). |
| Path Traversal Prevention | `server.ts` | Saved media filenames are generated server-side via `crypto.randomUUID()`, downloads enforce `/^[a-f0-9-]+\\.(webp\|jpg\|png\|webm\|mp4)$/`, and resolved paths are verified to stay inside `UPLOAD_DIR` / `TMP_UPLOAD_DIR`. |
| WhatsApp Link Safety | `src/lib/whatsapp.ts` | `buildWhatsAppUrl` strips non-digit characters from phone numbers and URL-encodes message text before constructing `https://wa.me/...` links. |
| Notification Integrity | `firestore.rules` | Notification creation requires `senderUid == request.auth.uid`, blocks self-notifications, enforces `read == false`, and verifies an underlying message or service request relationship via `isValidNotificationRelation`. |
| Error Isolation | `src/components/ErrorBoundary.tsx` | Top-level React error boundary and server error middleware prevent raw stack traces or uncaught component failures from crashing the UI or leaking server internals. |
| Secret Isolation | `.env.example`, `src/` | Verified zero server secrets (`SERVICE_ROLE_KEY`, private payment keys, or `GEMINI_API_KEY`) are exposed under `VITE_*` client env vars or bundled into `dist/`. |
| Consent-Gated Analytics | `src/lib/consentAnalytics.ts`, `server.ts` | `trackAnalyticsEvent` drops events unless consent is `'accepted'`, and `POST /api/analytics/event` accepts only an explicit allowlist of event names with zero PII. |

## PoC Verification

### Media URL URI Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URL Scheme Rendering |
| Impact | High |
| Affected File | `firestore.rules:40`, `src/lib/url.ts:7` |
| Test Scenario | Attempt to store `javascript:alert(1)` or `data:text/html,<script>...</script>` in a technician `avatarUrl`, shop `logoUrl`, or product `imageUrls` array and render it in the directory. |

#### How It Was Fixed
Added strict allowlist validation in Firestore rules (`isSafeMediaUrl`) requiring either empty string, `/api/media/<hex>.(webp|jpg|png|webm|mp4)`, or `https://`, paired with `sanitizeMediaUrl` at every frontend image, video, lightbox, and download render site.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client or script submits `avatarUrl: "javascript:alert(1)"` in a `technicians` or `shops` write | Enters Firestore write evaluation |
| 2 | Rules invoke `isSafeMediaUrl(data.avatarUrl)` at `firestore.rules:40` | Write is **Denied** because scheme does not match `/api/media/...` or `https://` |
| 3 | Even if legacy/external data contained a non-HTTP(S) URI, `sanitizeMediaUrl` at `src/lib/url.ts:7` runs before rendering `<img src>` or `<a href>` | Returns `""`, preventing navigation or media load |

#### Conclusion
**Fix Verified** - Neither Firestore writes nor frontend media elements accept `javascript:`, `data:`, or `vbscript:` URIs.

---

### Follow & Video Like Count Inflation and Orphaned Shop Products
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Uniqueness & Parent Ownership Checks |
| Impact | Medium |
| Affected File | `firestore.rules:595`, `firestore.rules:711`, `firestore.rules:757` |
| Test Scenario | An authenticated user creates multiple `follows` documents with random IDs (`rand1`, `rand2`) for the same `targetTechId`, or creates a `boutiqueItems` document pointing to another merchant's `shopId`. |

#### How It Was Fixed
Bound `follows` document IDs to `request.auth.uid + '_' + targetTechId`, bound `videoLikes` document IDs to `videoId + '_' + request.auth.uid`, and added `exists` + `get` ownership verification on the parent shop when creating `boutiqueItems`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated user sends `setDoc(doc(db, 'follows', 'rand1'), { followerUid: uid, targetTechId: techUid, ... })` | Enters `match /follows/{followId}` create rule |
| 2 | Rule at `firestore.rules:600` evaluates `followId == request.auth.uid + '_' + incoming().targetTechId` | Write is **Denied** for arbitrary IDs and duplicate writes |
| 3 | Authenticated user attempts to create a `boutiqueItems` record referencing another owner's `shopId` | `firestore.rules:716` checks parent shop `ownerUid == request.auth.uid` and **Denies** creation |

#### Conclusion
**Fix Verified** - Users can only hold one follow/like record per target and can only publish products inside shops they own.

---

### File Signature Spoofing & Unhandled Upload Errors
#### Summary
| Field | Value |
|---|---|
| Issue Type | File Type Validation Bypass & Unhandled Async Rejection |
| Impact | High |
| Affected File | `server.ts:120`, `server.ts:619`, `server.ts:985` |
| Test Scenario | Authenticated client sends `POST /api/media/upload` with `Content-Type: image/png` and body `<script>alert(1)</script>`, or sends malformed JSON/oversized payload to `/api/media/upload/init`. |

#### How It Was Fixed
Added `hasValidMagicBytes` verification against binary file headers on direct uploads and non-transcoded fallback completions, wrapped async handlers with `asyncHandler`, and installed an Express JSON error handler.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated request hits `POST /api/media/upload` with `Content-Type: image/png` and non-PNG bytes | Passes `express.raw` buffer parser |
| 2 | Handler invokes `hasValidMagicBytes(req.body, 'png')` at `server.ts:619` | Returns `false` because bytes do not start with `89 50 4E 47 0D 0A 1A 0A`; responds **HTTP 400** without writing to disk |
| 3 | Oversized or malformed request triggers Express middleware error | Caught by global JSON error handler at `server.ts:985`, returning structured **HTTP 400/413/500 JSON** |

#### Conclusion
**Fix Verified** - Spoofed media files are rejected before hitting disk, and route errors always produce safe JSON responses without crashing the server.

---

### API Rate Limiting, HTTPS Enforcement, Form Anti-Spam & Consent Analytics
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unthrottled API Requests, Form Abuse & Analytics Privacy |
| Impact | Medium |
| Affected File | `server.ts:739`, `server.ts:766`, `server.ts:820`, `src/lib/validation.ts`, `src/lib/consentAnalytics.ts` |
| Test Scenario | Submit an unallowlisted analytics event name, exceed `/api/*` rate limit window, or submit a form with the hidden honeypot field populated / rapid repeat clicks. |

#### How It Was Fixed
Added Express security headers + production HTTPS redirect (`server.ts:739`), sliding-window rate limiter (`server.ts:769`), strict allowlisted `POST /api/analytics/event` endpoint (`server.ts:820`), honeypot + cooldown anti-spam helper (`src/lib/validation.ts`), and consent-checked analytics tracker (`src/lib/consentAnalytics.ts`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `POST /api/analytics/event` with `{ event: "arbitrary_xss" }` | Server checks `ALLOWED_ANALYTICS_EVENTS.has(eventName)` at `server.ts:825` and returns **HTTP 400** |
| 2 | Automated script triggers >90 requests/min on `/api/*` from the same IP+path | `createRateLimiter` at `server.ts:791` sets `Retry-After` and returns **HTTP 429** |
| 3 | Bot fills hidden `<HoneypotField />` or double-submits form within cooldown | `checkFormAntiSpam` blocks submission in the browser without writing to Firestore |
| 4 | User chooses `Refuser non essentiels` in cookie banner | `trackAnalyticsEvent` exits early and emits zero network beacons |

#### Conclusion
**Fix Verified** - API routes enforce security headers and rate limits, forms block automated honeypot/flood submissions, and analytics only run after explicit user opt-in.

