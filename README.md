# Thursday Social website

The static site is deployed with GitHub Pages. The subscriber signup is at `/`,
and the authenticated SMS broadcast portal is at `/admin/`.

## Custom domains

The site's main address is `https://www.thursdaysocialclub.com`.
`thursdaysocialclub.com` redirects to it through GitHub Pages, and
`beltlinesocialclub.com` / `www.beltlinesocialclub.com` forward to it through
Namecheap. All page and asset paths are relative, so the site works at the
domain root. Once the custom domain is set, GitHub redirects
`https://thezachmartin.github.io/Thursday-Social-Website/` to it.

**Prerequisite:** the backend API's CORS settings must allow
`https://www.thursdaysocialclub.com`, or signup and admin requests from the new
domain will fail. That change lives in the `Thursday-Social` backend repository.

### 1. Namecheap DNS for thursdaysocialclub.com

In Namecheap, open **Domain List > thursdaysocialclub.com > Manage > Advanced DNS**.
Delete any default parking records (such as a `CNAME` for `www` to
`parkingpage.namecheap.com` or a `URL Redirect Record` for `@`), then add:

| Type | Host | Value |
|---|---|---|
| A Record | `@` | `185.199.108.153` |
| A Record | `@` | `185.199.109.153` |
| A Record | `@` | `185.199.110.153` |
| A Record | `@` | `185.199.111.153` |
| AAAA Record | `@` | `2606:50c0:8000::153` |
| AAAA Record | `@` | `2606:50c0:8001::153` |
| AAAA Record | `@` | `2606:50c0:8002::153` |
| AAAA Record | `@` | `2606:50c0:8003::153` |
| CNAME Record | `www` | `thezachmartin.github.io.` |

Use **Automatic** TTL. The AAAA records are optional IPv6 support. Do not add
wildcard (`*`) records.

### 2. GitHub Pages settings

1. In **Settings > Pages**, enter `www.thursdaysocialclub.com` under
   **Custom domain** and click **Save**. Pages deploys from the `main` branch, so
   GitHub stores this setting in the root `CNAME` file. Keep that file in place.
2. Recommended: verify the domain to prevent takeovers. In your GitHub account
   **Settings > Pages > Add a domain**, enter `thursdaysocialclub.com`, add the
   `TXT` record GitHub shows in Namecheap Advanced DNS, then click **Verify**.
3. Wait for the DNS check to pass and the certificate to be issued (up to 24
   hours), then select **Enforce HTTPS**.

If the DNS check fails right after the DNS change, the records may not have
propagated yet. Once `dig` shows the expected records, click **Check again**.
If the check still fails, click **Remove**, then save the domain again. Until
GitHub issues the certificate, `https://` shows a certificate error
(`NET::ERR_CERT_COMMON_NAME_INVALID`), while `http://` loads the site.

### 3. Forward beltlinesocialclub.com

In Namecheap, open **Domain List > beltlinesocialclub.com > Manage > Advanced DNS**,
delete the existing `@` and `www` records, then add:

| Type | Host | Value | Redirect type |
|---|---|---|---|
| URL Redirect Record | `@` | `https://www.thursdaysocialclub.com` | Permanent (301) |
| URL Redirect Record | `www` | `https://www.thursdaysocialclub.com` | Permanent (301) |

**HTTPS limitation:** Namecheap's redirect works when visitors type
`http://beltlinesocialclub.com` or just `beltlinesocialclub.com`. Namecheap does
not provide a certificate for the forwarding domain, so visitors who explicitly
open `https://beltlinesocialclub.com` see a browser security error. Browsers that
upgrade to HTTPS automatically may also show this error. Supporting HTTPS on
the forwarded domain requires a redirect service or host that issues certificates
for it.

### 4. Check the setup

```sh
dig thursdaysocialclub.com +noall +answer -t A
dig www.thursdaysocialclub.com +noall +answer
curl -sI http://beltlinesocialclub.com | grep -i location
```

Then confirm `https://www.thursdaysocialclub.com`, `https://thursdaysocialclub.com`,
and `http://beltlinesocialclub.com` all land on the www site. Admin session storage
is per domain, so administrators sign in again on the new address.

## Signup background video

The homepage uses `assets/background.mp4`, a muted, looping H.264 video optimized
for web playback. It fills the viewport, cropping from the center as needed; the
portrait clip is cropped more on wide screens. A dark overlay keeps the signup
content readable. The video, poster fallback, and overlay share one fixed layer
sized to the large viewport so mobile browser controls cannot expose a separate
image or colored border. The background extends into phone safe areas while the
signup content stays clear of notches and the home indicator.

The signup page fits a single small viewport (`100svh`) without page scrolling.
Its body is fixed to the viewport because `overflow: hidden` alone can leave an
unwanted document scroll indicator on iOS.
Logo size and spacing adapt to screen height, with a two-column layout on short
landscape screens. The form and confirmation share the same viewport, independently
of the taller background layer.

The shared stylesheet URL in `index.html` and `admin/index.html` includes a
version query. Bump it in both places when changing `styles.css` so returning
visitors fetch the updated layout.

`assets/background-poster.jpg` provides a still-image fallback while loading,
when playback is unavailable, or when JavaScript is disabled. Visitors who prefer
reduced motion see the still image without loading or playing the video.
To replace the clip, update both assets, keeping the MP4 H.264-compatible with
fast-start metadata and no audio track.

## Admin frontend configuration

Public browser configuration lives in `config.js`:

- AWS region: `us-east-1`
- Cognito user pool: `us-east-1_MgIIQ8dKB`
- Cognito web client: `7g5h92qh2k10tv7edrnsqlk50n`
- Active count:
  `GET https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/active-count`
- Broadcast submission:
  `POST https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/sendMessages`
- Event audiences use `POST /admin/events/{eventId}/sync`,
  `GET /admin/events/{eventId}/active-count`, and
  `POST /admin/events/{eventId}/sendMessages` on the same API stage. Both
  audiences use the same job progress endpoint.
- Job progress:
  `GET https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/jobs/{jobId}`
- Send-enabled host allowlist: `www.thursdaysocialclub.com` and
  `thezachmartin.github.io` over HTTPS

These identifiers and HTTPS endpoints are safe frontend configuration. Do not add
AWS IAM credentials, Cognito client secrets, Twilio credentials, or other secrets
to this repository.

## Admin workflow

Unlike the single-screen signup page, the admin dashboard scrolls with the
document so the review controls and broadcast progress remain reachable.

Administrators sign in through Cognito `USER_SRP_AUTH`. The portal restores the
Cognito session from session storage, requires membership in the `admins` group,
and sends the Cognito ID token in every admin API request.

The composer preserves the entered text exactly and accepts GSM-7 messages up to
10 segments per recipient. A single segment holds 160 septets; longer messages
use 153 per segment. Extension characters such as `^` and `€` need two septets
in the same segment. The composer and confirmation show segments per recipient,
total billable segments, and estimated cost rounded up to the cent.
Choose **Main subscribers** (default) or **Santa Crawl**
(`evt-8km4LkQ0dnO365z`) to see the eligible recipient count and estimated cost.
For Santa Crawl, select **Sync Santa Crawl guest list** before each send. Only
after the sync succeeds does the portal fetch the eligible count; the number
synced is not the recipient count. Switching away or submitting a broadcast
requires a fresh sync before reviewing another Santa Crawl send. Empty
or unavailable audiences cannot send; there is no fallback to the main list.
The backend handles guest sync and eligibility; the browser receives only an
aggregate count. Review the exact message, audience, and cost before confirming.

**Backend prerequisite for production:** Both send routes still receive one
`{ message, idempotencyKey }` request for the whole text. In the `Thursday-Social`
backend, `infrastructure/lib/mvp-stack.ts` defaults `MAX_SEGMENTS_PER_RECIPIENT`
to 1, and `shared/broadcast.ts` rejects messages exceeding that cap. Set the
backend cap to match the composer and update backend segment counting to keep
GSM extension pairs together before enabling multipart sends in production.
The browser does not split or retry rejected messages as separate broadcasts.

Only explicitly allowlisted HTTPS production hosts can confirm and submit.
Localhost, `file://`, LAN, test, and staging previews can validate and estimate
messages, but cannot send a production broadcast.

When `mockAdminFlowOnLocalhost` is enabled in `config.js`, opening `/admin/` on
`localhost`, `127.0.0.1`, or `[::1]` accepts any valid, non-empty login form
values without contacting Cognito and uses mock subscriber data. Review and
confirmation remain available, but Send simulates queued, sending, and completed
progress entirely in the browser without calling the production backend.

Confirmed submissions use a browser-generated, cryptographically random
idempotency key. A retry of the same uncertain request reuses its key; editing the
message or intentionally beginning another broadcast creates a new key. The
retry key and current job ID are stored separately for each audience. Selecting
an audience resumes polling its saved job, including after a refresh. Completed or
failed results remain until the administrator dismisses them or confirms another
broadcast.

Run `npm test` for the mocked admin integration tests. Tests use only local mock
URLs and never call the production broadcast endpoint.
