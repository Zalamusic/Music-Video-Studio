# CutLoopz Premiere | engineering handoff

> This is the previous release record. For this ZIP’s current changes, pricing, and production verification, use [PREMIERE-RELEASE-CORRECTIONS.md](PREMIERE-RELEASE-CORRECTIONS.md).

Base: `CutLoopz-Premiere-Dot-Lite(1).zip`. Preserved the Premiere design and
existing public pages, evaluator, creative planning and owner-only tools. A
file-by-file comparison is in `PREMIERE-FILE-CHANGES.txt`. No changes to the live
site, merchant account or customer data were made.

## What changed

| Area | Integrated behavior |
| --- | --- |
| Customer flow | Create My Video is available on intake. The studio needs rights confirmation, an uploaded MP3/WAV of sufficient length, and at least one owned visual reference. Planning is optional. No Prepare My Video, narrative approval, storyboard approval or approval-frame generation is required. Old order mutation URLs are retired; existing order history reads still work. |
| PayPal | Server locks the price and creates the order. Before starting production, the server verifies PayPal order and capture status, amount, currency, merchant, local order binding and customer ownership. Duplicate requests and uncertain capture responses are reconciled, not charged twice by design. Live quotes are $24.99 for 15–60 seconds or $79.99 for 65–360 seconds; long sandbox quotes retain $69.99. Existing orders remain locked. |
| OBIN | Paid jobs go through audio analysis, scene planning, artist direction, scene-level wardrobe/identity and blocking, engine routing, safe continuation, editing and delivery. The built-in director can operate without a text model. With configured model credentials, the production director can use structured AI direction and optional visual QA. |
| Managed render | MiniMax H3 Max reference-to-video supports visual shots; LTX 2.3 audio-to-video gets the corresponding audio slice for singing shots. FFmpeg handles timing, assembly, and the original soundtrack. Basic supports up to six identity photos; the MiniMax request deliberately limits how many stills it sends to bound costs. No Render GPU or separate paid MuseTalk step is required. |
| Glamour | Optional prepaid terms, server-verified activation/renewal, saved wardrobe labels, shot-level outfit assignment, expiration and deduplicated reminders. A new outfit is used at a cut, and an already-paid job retains its saved assignment even after expiration. No auto-renewal or membership restriction on Basic identity photos. |
| Artist and owner | Persistent order and alert records, authenticated Cinema playback/download, owner resolution controls, external creator listings and verified live reward qualification. A qualified reward is reserved and redeemed through server-side order pricing. |
| Social | Finished videos show compact TikTok, Instagram, YouTube, and Facebook buttons in Cinema, plus MP4 download and optional native device sharing (up to 32 MiB on supported browsers). The artist chooses what to upload. No connected publishing API, automatic post, or private playback URL shared. |
| Throughput | Two jobs can make progress together. Independent shots may overlap, while dependent shots wait. The queue checks every five seconds and FFmpeg assembly remains bounded. Tests exercised parallel slots using simulated provider receipts; actual render speed was not measured. |
| Deployment | Locked Node dependencies, documented Render variables and disk settings, `/healthz`, and an offline reconciliation path for stale worker locks. Core customer operations no longer depend on the legacy pilot toggle. Owner laboratory controls and explicit paid/spending safeguards remain. |

The checkout package supports videos and soundtrack-led short films through the
same workflow (use story-only direction when no visible singing is wanted). It
is not a separate dialogue generation or arbitrary film-editing product.

## Verified locally with real application components

- Node 22 HTTP startup and graceful restart on the same local disk. A persisted
  sign-in and saved artist name, title, genre and vibe were read back.
- Signed-in upload validation with a local WAV test fixture and image. Cross-account
  access was rejected. A disabled checkout did not create a charge.
- SQLite order price, attempt/capture deduplication, durable queue, customer
  purchase notification and live reward pricing/redeeming under mocked payment. Delivery ownership/expiration was tested with local
  fixture bytes, not a generated customer video.
- Audio analysis and slicing, per-shot routing/wardrobe decisions, continuity
  metadata and worker state transitions. A separate local FFmpeg editing test
  decoded temporary synthetic test patterns only; no artist video was created.
- Mobile-sized Chromium (393 px): no page-width overflow on landing, Studio,
  Evaluator, artist page, Creator Directory, Glamour, rewards and Cinema.
  Studio restored the artist field, audio and photo after reloading.
- The paid fal submission path makes one HTTPS POST per approved shot submission. A simulated uncertain/failed POST was not retried.
- Local checkout and Glamour UI harnesses tested the controls at 393 px.
  Browser tests used fixture responses and did not connect to paid services.
- A dependency audit reported no known production npm advisories at test time.
  This is not a security guarantee.

## Simulated or not verified

- PayPal was simulated. Live credentials, merchant settings, web checkout on the
  deployed domain and real money movement were not exercised. Automatic
  PayPal refund/dispute reconciliation is not provided; an operator must handle
  reconciliation before approving further work on affected orders.
- Cloud generation, AI QA responses, provider turnaround, generated motion,
  lip sync, realistic extras, and final visual quality were not verified.
  Generation and approval of those outputs require a separately authorized real
  test by the operator. Legacy owner experiments remain isolated; unverified
  local/GPU/experimental generators were not enabled for paying customers.
- SMTP/Resend reminder delivery and browser push providers were simulated or
  tested without external delivery. Real delivery needs configured account
  credentials and device enrollment. No real messages were sent.
- Render/Docker image build, persistent disk behavior on the existing Render
  service, Upstash access with the live account, and optional CPU model weights
  have not been verified on that infrastructure. No deployment occurred.
- Social platforms do not have delegated publish permissions in this release.
  Posting and audience selection happen on the chosen platform, not in CutLoopz.
- A sustained multi-user capacity/load test, orphan-upload cleanup policy, and automatic video-payment webhooks are not included. Users can check a pending approval from Resume My Order.
- Unsettled legacy payments and reward history must be reconciled by an operator
  using the original merchant/account evidence. No historical entitlement was
  invented or written to live storage.

Start with `README.md`, `.env.example`, and `GLAMOUR-INTEGRATION.md`.

## Test totals

The pinned Node 22 offline release suite passed 17 tests in `npm run test:premiere`.
A further regression run passed 24 tests covering existing checkout, payment
transport, loyalty, uploads, evaluator separation, owner Studio, navigation and
backup behavior. Chromium also verified the four Cinema platform controls, no
mobile overflow, owner-only visibility, and device sharing using a mocked OS
picker. Source logos are inline [Simple Icons](https://simpleicons.org/) artwork;
the named social brands are not affiliated with CutLoopz.
