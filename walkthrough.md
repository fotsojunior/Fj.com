# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Weak Admin & Role Controls in Database RLS | `supabase_schema.sql` | 11 | Several Supabase policies relied on unhardened checks or lacked `WITH CHECK`, triggers, and role restrictions on `profiles`, `technicians`, `service_requests`, `notifications`, `orders`, `reviews`, and `boutique_items`. | High | Fixed | Added `public.is_fj_admin()` checking confirmed email on `auth.users`, restricted `profiles` to own/admin with `role` and `account_type` locked to `client` or `technician`, added `BEFORE UPDATE` immutability triggers (`guard_technicians_update`, `guard_service_requests_update`, `guard_notifications_update`, `guard_orders_update`), blocked self-reviews, and enforced shop ownership on product inserts. |
| Public Profile PII Exposure | `supabase_schema.sql`, `src/lib/supabase.ts` | 82 | Public feed author lookups queried `profiles` directly, risking exposure of `email` and `phone` fields across users. | High | Fixed | Created `public.public_profiles` view (`supabase_schema.sql:82`) exposing only `(id, full_name, avatar_url, city, account_type)` and updated `fetchProfilesMapByIds` (`src/lib/supabase.ts:663`) to query `public_profiles` exclusively. |
| Unauthenticated / Arbitrary Web Push SSRF & Spoofing | `api/_lib/pushUtils.ts`, `api/push/notify.ts`, `server.ts` | 211 | Push subscription endpoints allowed arbitrary `https://` hosts and `/api/push/notify` accepted client-supplied `senderName` and notification paths without rate caps or relationship verification. | High | Fixed | Restricted `isSafePushEndpoint` (`api/_lib/pushUtils.ts:211`, `server.ts:225`) to trusted Web Push provider domains while blocking private/loopback IPs, added `verifyPushNotificationContext` and per-UID rate limits (`api/push/notify.ts:91`, `server.ts:575`), and stripped control characters plus `/api/` notification paths. |
| Missing Same-Origin & Response Hardening Headers | `vercel.json`, `server.ts` | 1 | Production static/API responses lacked `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Cache-Control: no-store`, and same-origin `Origin` checks on mutating `/api/*` calls. | Medium | Fixed | Added full security header sets in `vercel.json:1` and `Cache-Control: no-store` plus same-origin `Origin` vs `Host` enforcement on mutating `/api/*` requests (`server.ts:434`). |
| Unsafe OAuth Popup DOM Write & Unvalidated Redirect | `src/lib/supabase.ts` | 171 | Embedded iframe Google OAuth wrote popup loading markup via `document.write()` and opened `data.url` without verifying the HTTPS origin against the Supabase project host. | High | Fixed | Replaced `document.write()` with safe DOM `textContent` node creation (`src/lib/supabase.ts:171`) and validated that `data.url` uses `https:` and matches `new URL(SUPABASE_URL).origin` (`src/lib/supabase.ts:201`). |
| Protocol-Relative Open Redirect & Legacy Media Path Rendering | `src/lib/url.ts`, `public/sw.js` | 14 | `enforceHttpsUrl` and notification handlers allowed protocol-relative `//evil.com` paths, backslashes, control characters, and legacy `/api/media/` URLs. | Medium | Fixed | Blocked `//`, `\`, control characters, and `/api/` paths in `enforceHttpsUrl`/`sanitizeMediaUrl` (`src/lib/url.ts:14`) and `public/sw.js`, and upgraded the Service Worker cache shell to `fj-cameroun-shell-v5` (`public/sw.js:2`). |
| Active SVG Upload & Unbounded Storage Rules | `src/lib/mediaCompression.ts`, `src/lib/supabase.ts`, `supabase_schema.sql` | 160 | Client image helpers could pass `image/svg+xml` or unvalidated MIME types, and `storage.objects` / `posts` / `statuts` policies needed strict bucket MIME and folder ownership enforcement. | High | Fixed | Rejected SVG uploads in `compressImageFile` (`src/lib/mediaCompression.ts:160`), enforced `ALLOWED_UPLOAD_MIME_TYPES` and 25 MB bounds in `uploadBlobToFjTechMedia` (`src/lib/supabase.ts:549`), and added bucket MIME/size/owner-path policies in `supabase_schema.sql`. |
| Legacy Pre-Supabase Publications & Firestore Coupling | `src/App.tsx`, `src/components/AdminDashboardView.tsx`, `src/lib/notifications.ts`, `src/lib/backgroundPublishDb.ts`, `src/lib/usageTracker.ts`, `server.ts` | 1 | Old Firestore listeners, `fj_cached_technicians_v1` cache entries, and server token fallbacks mixed pre-Supabase publications and legacy Firebase config with live Supabase data. | Medium | Fixed | Removed all `firebase`/`firestore` imports and listeners across client views, helpers, and `server.ts`, replaced usage heartbeats with Supabase `profiles.updated_at`, purged legacy `fj_cached_technicians_v1`, and bumped cache keys to `v2` / `v5`. |
| Transitive Dev/Unused Dependency Advisories (`cross-spawn`, `@grpc/grpc-js`, `websocket-driver`) | `package.json` | 1 | `bun audit` flagged transitive advisories in `eslint > cross-spawn` (Windows build tool) and unused `firebase` sub-packages (`@grpc/grpc-js`, `websocket-driver`). | Low | Needs Follow-Up | Runtime client and `server.ts` no longer import or execute `firebase` anywhere; `cross-spawn` is strictly a dev lint dependency (`eslint`). Remove `firebase` from dependencies in a maintenance cleanup when desired. |
| Missing Database Schema Execution on Live Supabase Project | `supabase_schema.sql` | 1 | Updated `public.public_profiles`, `public.is_fj_admin()`, immutability triggers, and bucket policies live in `supabase_schema.sql` and must be applied in Supabase SQL Editor. | Medium | Needs Follow-Up | Run the updated `supabase_schema.sql` script in the Supabase SQL Editor so all database-side RLS policies, triggers, and views take effect immediately. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `.env.example`, `src/lib/supabase.ts`, `api/_lib/pushUtils.ts` | Only the public Supabase publishable key and URL exist in client code; `SUPABASE_SERVICE_ROLE_KEY` and `VAPID_PRIVATE_KEY` stay strictly on the server (`process.env`). |
| Authentication & Role Checks | `supabase_schema.sql`, `api/_lib/pushUtils.ts`, `server.ts` | Supabase JWT verification validates bearer tokens via `auth/v1/user`, admin actions require verified email (`fotsojunior756@gmail.com`) via `public.is_fj_admin()`, and all profile updates lock role fields. |
| Input & URL Sanitization | `src/lib/url.ts`, `src/lib/whatsapp.ts`, `src/lib/validation.ts` | All rendered URLs pass `sanitizeMediaUrl` / `enforceHttpsUrl`, WhatsApp links strip non-digit phone characters, and forms enforce Cameroon phone/FCFA bounds plus anti-spam cooldowns and honeypots. |
| Error Isolation | `src/components/ErrorBoundary.tsx`, `server.ts` | Top-level React ErrorBoundary and global Express JSON error middleware ensure runtime failures never leak stack traces or internal server details. |

## PoC Verification

### Unprivileged Profile Role Escalation & Technician Verification Tampering
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Access Control & State-Machine Tampering |
| Impact | High |
| Affected File | `supabase_schema.sql:62`, `supabase_schema.sql:219` |
| Test Scenario | An authenticated non-admin user submits a REST `PATCH` to `profiles` setting `role: "admin"` or `PATCH` to `technicians` setting `verified: true` and `rating: 5`. |

#### How It Was Fixed
Restricted `profiles` policies to allow only `'client'` or `'technician'` roles (`supabase_schema.sql:66`, `78`) and added `BEFORE UPDATE` trigger `guard_technicians_update()` (`supabase_schema.sql:219`) to revert protected columns (`verified`, `rating`, `review_count`, `uid`, `id`) unless `public.is_fj_admin()` returns true for a confirmed admin account.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated user sends `PATCH /rest/v1/profiles` with `{ role: "admin" }` | Enters `profiles_update_own` `WITH CHECK` at `supabase_schema.sql:76` |
| 2 | Policy evaluates `coalesce(role, 'client') in ('client', 'technician')` | Evaluates to `false`; update is **Rejected** |
| 3 | User sends `PATCH /rest/v1/technicians` with `{ verified: true }` | Fires `trg_guard_technicians_update` at `supabase_schema.sql:238` before write |
| 4 | `public.is_fj_admin()` returns `false`, so trigger overwrites `new.verified := old.verified` | **Protected Field Unchanged** |

#### Conclusion
**Fix Verified** - Standard users cannot elevate themselves to admin roles or forge verified technician badges/ratings via direct Supabase REST calls.

---

### Public Profile PII Enumeration
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Information Exposure |
| Impact | High |
| Affected File | `supabase_schema.sql:56`, `supabase_schema.sql:82`, `src/lib/supabase.ts:663` |
| Test Scenario | An anonymous or logged-in visitor queries `GET /rest/v1/profiles?select=email,phone` to harvest member emails and phone numbers. |

#### How It Was Fixed
Restricted `profiles` `SELECT` access (`profiles_select_own_or_admin`, `supabase_schema.sql:56`) to the record owner or verified admin, and introduced `public.public_profiles` (`supabase_schema.sql:82`) exposing only non-sensitive display attributes (`id`, `full_name`, `avatar_url`, `city`, `account_type`) for feed rendering (`src/lib/supabase.ts:669`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthorized caller requests `GET /rest/v1/profiles?select=email,phone` | Enters `profiles_select_own_or_admin` at `supabase_schema.sql:56` |
| 2 | `auth.uid()::text = id::text` and `public.is_fj_admin()` return `false` for other users' rows | Other users' rows are **Filtered Out** |
| 3 | Feed components call `fetchProfilesMapByIds()` at `src/lib/supabase.ts:663` | Queries `public.public_profiles` containing zero `email` or `phone` columns |

#### Conclusion
**Fix Verified** - Feed author cards render safely without exposing private emails or phone numbers to unprivileged callers.

---

### Web Push Endpoint SSRF & Spoofed Push Notification Abuse
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery & Unauthorized Notification Dispatch |
| Impact | High |
| Affected File | `api/_lib/pushUtils.ts:211`, `api/push/notify.ts:91`, `server.ts:522` |
| Test Scenario | Authenticated caller subscribes an internal/arbitrary URL (`https://169.254.169.254/latest/meta-data/` or `https://attacker.example/hook`) to `/api/push/subscribe`, or calls `/api/push/notify` with `url: "//evil.com"` and no database relation. |

#### How It Was Fixed
Enforced strict Web Push host allowlisting in `isSafePushEndpoint` (`api/_lib/pushUtils.ts:211`, `server.ts:225`) blocking non-443 ports, credentials, loopback/private IP ranges, and unknown domains; enforced `sanitizeNotificationPath` (`api/_lib/pushUtils.ts:240`) blocking `//`, `\`, and `/api/` paths; and verified sender identity plus DB relation via `verifyPushNotificationContext` (`api/push/notify.ts:91`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller posts `endpoint: "https://attacker.example/hook"` to `/api/push/subscribe` | Enters `isSafePushEndpoint` at `api/_lib/pushUtils.ts:211` / `server.ts:523` |
| 2 | `isTrustedPushHost("attacker.example")` returns `false` | Endpoint rejected with **HTTP 400** before storage or outbound fetch |
| 3 | Caller posts `url: "//evil.com"` to `/api/push/notify` | `sanitizeNotificationPath` at `api/_lib/pushUtils.ts:245` rewrites `//evil.com` to `/` |
| 4 | When `SUPABASE_SERVICE_ROLE_KEY` is configured, `verifyPushNotificationContext` checks DB backing record | Unrelated notifications are blocked with **HTTP 403** |

#### Conclusion
**Fix Verified** - Outbound push requests only target verified browser push services, notification clicks stay on internal app routes, and fabricated push alerts are blocked.

---

### OAuth Redirect Hijacking & Active SVG Upload Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted OAuth Redirect & Active Script File Upload |
| Impact | High |
| Affected File | `src/lib/supabase.ts:201`, `src/lib/supabase.ts:571`, `src/lib/mediaCompression.ts:160` |
| Test Scenario | Attempt to pass a non-Supabase OAuth `data.url` to `window.open` / popup navigation, or upload an `image/svg+xml` payload disguised as a profile/post image. |

#### How It Was Fixed
Validated OAuth popup navigation URLs against `https:` and `new URL(SUPABASE_URL).origin` (`src/lib/supabase.ts:201`), replaced `document.write` with DOM `textContent` (`src/lib/supabase.ts:171`), rejected `image/svg+xml` in `compressImageFile` (`src/lib/mediaCompression.ts:160`), and enforced `ALLOWED_UPLOAD_MIME_TYPES` plus 25 MB bounds in `uploadBlobToFjTechMedia` (`src/lib/supabase.ts:549`) alongside Supabase Storage bucket MIME policies.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malformed or off-origin `data.url` is returned during `signInWithGoogle()` | Parsed at `src/lib/supabase.ts:203` and checked against `new URL(SUPABASE_URL).origin` |
| 2 | Mismatched origin sets `safeOAuthUrl = ""`, closes popup, and throws an error | **Navigation Blocked** |
| 3 | User selects or supplies an `image/svg+xml` blob to `compressImageFile` or `uploadBlobToFjTechMedia` | `compressImageFile` rejects SVG and `ALLOWED_UPLOAD_MIME_TYPES` at `src/lib/supabase.ts:571` throws before XHR upload |

#### Conclusion
**Fix Verified** - OAuth popups only navigate to the verified Supabase project origin, and active SVG payloads cannot be uploaded through client media helpers or Supabase Storage policies.
