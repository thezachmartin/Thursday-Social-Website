# Thursday Social website

The static site is deployed with GitHub Pages. The subscriber signup is at `/`,
and the authenticated SMS broadcast portal is at `/admin/`.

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
- Audience list (`adminAudiencesEndpoint`):
  `GET https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/audiences`
  returns `{ audiences: [{ id, label, requiresSync }] }` in display order. The
  `main` audience is selected by default. Entries with missing fields or a
  repeated `id` are left out; the rest stay usable.
- Every audience, including the main list, uses
  `GET /admin/audiences/{id}/active-count` and
  `POST /admin/audiences/{id}/sendMessages` on the same API stage. Audiences with
  `requiresSync: true` also use `POST /admin/audiences/{id}/sync`. All
  audiences share the job progress endpoint.
- Job progress:
  `GET https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/jobs/{jobId}`
- Send-enabled host allowlist: `thezachmartin.github.io` over HTTPS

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
After sign-in, the audience dropdown is built from the backend audience list,
so adding a list (for example **Main subscribers**, **Santa Crawl**, or the
small **Test** list for trial messages) needs no website change. Recipient lists
live only in the backend; no phone numbers are stored in this repository. If the
list cannot be loaded, the portal shows an error, keeps sending disabled, and
**Refresh estimate** retries; there is no fallback list.
Choose an audience to see the eligible recipient count and estimated cost.
For audiences that require a sync, such as Santa Crawl, select
**Sync {label} guest list** before each send. Only
after the sync succeeds does the portal fetch the eligible count; the number
synced is not the recipient count. Switching away or submitting a broadcast
requires a fresh sync before reviewing another send to that audience. Empty
or unavailable audiences cannot send; there is no fallback to the main list.
The backend handles guest sync and eligibility; the browser receives only an
aggregate count. The confirmation names the audience and the button reads
**Send to {label}**. Review the exact message, audience, and cost before
confirming.

**Release order:** deploy the backend's `/admin/audiences` routes before
publishing this site; the admin page cannot load audiences without them.

**Backend prerequisite for production:** Each send route still receives one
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

After changing `config.js`, `admin/core.js`, or `admin/admin.js`, update that
script's `?v=` hash in `admin/index.html` so browsers do not pair the new page with
an old cached script. `npm test` fails and prints the correct value if it is stale.

Run `npm test` for the mocked admin integration tests. Tests use only local mock
URLs and never call the production broadcast endpoint.
