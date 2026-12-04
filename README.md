# CutLoopz Premiere

Existing Premiere design, one customer checkout and production path. This archive
contains the application source, locked Node dependencies, CPU-only Docker
configuration, and local validation tests. It does not contain secrets, customer
account data, or model weights.

## Start locally without charges

Install Node 22.13 or newer in the 22.x line, FFmpeg/FFprobe and Python 3.
From this directory:

```sh
npm ci --ignore-scripts
npm run test:premiere
OUTPUT_DIR="$PWD/outputs" ENABLE_PAID_GENERATION=false npm start
```

Open http://localhost:3000. Without provider configuration you can sign in,
use drafts and account features, and see that paid checkout is disabled. Use a
fresh local output directory, not a copy of live customer data. The test command
uses isolated local fixtures and no real provider credentials.

Alternatively build/run the Dockerfile. It provisions a CPU-only Python virtual
environment for the optional music intelligence. No local GPU worker is needed
for the managed customer workflow.

## Render installation

1. Extract the **whole ZIP** and copy the contents to a new Git branch rooted
   at `package.json`. Do not replace your live branch or run historical
   auto-installer workflows. Review the change list and validation report.
2. Back up the existing disk and databases before a rollout. Preserve the current
   `OUTPUT_DIR`, `CUTLOOPZ_CUSTOMER_PRIVATE_ROOT`, and existing Upstash URL and
   token, if in use. Do not start a second service or worker on the production disk.
3. Use a Docker Web Service. Start command is the Dockerfile default. Render
   supplies `PORT`. Set HTTP health-check path to `/healthz` and use **one
   service instance with a persistent disk**. Both output and customer-private
   paths must be inside the persistent mount (usual existing mount:
   `/app/outputs`). Place any durable model data there too.
4. Set `CUTLOOPZ_APP_URL` to your own HTTPS site origin. Start with
   `ENABLE_PAID_GENERATION=false`, `CUTLOOPZ_LIVE_CHECKOUT_ENABLED=false`, and
   `CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED=false`. Inspect sign-in, uploads,
   account, Cinema, and notification surfaces before turning on billing. Neither
   an HTTP health check nor availability proves live PayPal or fal connectivity.
5. Use the existing configuration entries in `.env.example`. Configure live
   values only after the owner authorizes live checkout and provider spending.

[Render persistent disk requirements](https://render.com/docs/disks) ·
[Render HTTP health checks](https://render.com/docs/health-checks)

### Production configuration

| Purpose | Required / behavior |
| --- | --- |
| Live video checkout | `PAYPAL_ENV=live`, `CUTLOOPZ_LIVE_CHECKOUT_ENABLED=true`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, and `PAYPAL_MERCHANT_ID` from the same live merchant. If the generic entries are unset, their `PAYPAL_LIVE_*` counterparts are accepted in live mode. Never reuse live credentials in sandbox. |
| Managed providers | `ENABLE_PAID_GENERATION=true`, `FAL_KEY`, `CUTLOOPZ_PRICING_VERIFIED=true` and a verified positive USD cost per five-second clip in both `CUTLOOPZ_MINIMAX_5S_USD` and `CUTLOOPZ_LTX_5S_USD`. The current verified-budget floors are $0.46 for MiniMax and $0.51 for LTX per five seconds. Confirm current prices before enabling. The worker uses a $40 internal video-render budget per job; it is not a provider account-level spending cap. |
| OBIN enhancements | Set `OPENAI_API_KEY` and `CUTLOOPZ_OBIN_MODEL` for model-assisted planning/review if desired. Without these OBIN uses its built-in directing rules. Additional model calls can have separate costs, outside the video-provider budget. Optional rejected-shot retry uses the same authorized render budget; enable only via `CUTLOOPZ_OBIN_RETRY_ENABLED=true`. |
| Glamour | Optional and separate from video checkout. Configure its `PAYPAL_LIVE_*` credentials plus `CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED=true` and the documented HTTPS return URL matching the dashboard. The supplied design sells fixed-length terms; do not assume automatic rebilling. |
| Notifications | In-app works from the same database. Set `CUTLOOPZ_NOTIFICATION_OWNER_ID` to the owner’s internal account ID for owner alerts, and configure the VAPID trio for optional browser push. HTTPS, an enrolled browser and device permission are required. Mail-related features use the existing configured SMTP or Resend values. |
| Music intelligence | FFmpeg is required. Librosa, CPU genre-model weights, and transcription model weights are optional. See `STAGE6_DEPLOYMENT.md` for model provisioning; keep optional remote model/API keys private. |

Current customer checkout does not need the obsolete
`CUTLOOPZ_CUSTOMER_PILOT_ENABLED` switch. Leave any legacy lab/provider controls
off unless separately using those owner-only tools. Enabling paid generation
while in PayPal sandbox can still incur **real fal costs**; PayPal mode does not
control the fal account. Do not use real provider credentials for a local test.

Sandbox orders and live orders are stored separately. Do not rename or copy an
orders database between environments. Do not delete a stale production lock:
stop all workers, take a backup, then inspect with
`node customer-lock-recovery.mjs /app/outputs/customer-private`.
After reconciling the outstanding orders with PayPal and the provider, an
authorized operator can rerun with `--apply --all-workers-stopped
--provider-jobs-reconciled`. This archives the lock and preserves order data.
An unbound claimed order requires manual review before recovery.

### Model references

[MiniMax H3 Max reference-to-video](https://fal.ai/models/minimax/h3-max/reference-to-video) · [LTX 2.3 audio-to-video](https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video) · [PayPal Orders v2](https://developer.paypal.com/api/orders/v2)

### Operator sign-off

This release is not deployed. Run the local test suite and consult
`PREMIERE-VALIDATION.md` for verified, simulated and unverified paths. Before
public launch, explicitly authorize a controlled merchant checkout, validate the
provider receipts and a full video, and check the live account notifications.
Do not assume club-quality video or accurate lip sync from simulated tests.

### Price tiers and bounded concurrency

Artist checkout offers the same production path at both lengths: **$24.99**
for 15–60 seconds and **$79.99** for 65–360 seconds (USD, in five-second
increments). The long sandbox quote keeps its existing test price of $69.99.
Server-validated duration sets the base rate, rewards apply to that rate, and
existing orders keep the original locked quote. The Social Cut has a $12 internal provider-video reservation cap (the longer-video cap remains $40). Verify margins and service costs before launch; hosting, payment and optional analysis costs are separate.

Defaults: `CUTLOOPZ_PRODUCTION_JOB_WORKERS=2`,
`CUTLOOPZ_PRODUCTION_SCENE_WINDOW=2`. An independent shot may be submitted
while another shot is processing. Shots that reuse a preceding frame wait for
that frame. The scheduler checks the bounded active queue every five seconds
and serializes final assembly. Select 1–4 jobs and 1–3 in-flight shots per job
after testing your Render and managed-provider limits. With the default caps,
up to four tracked shots normally run at once. An uncertain paid submission
still goes to manual reconciliation. No quality checks were removed to gain
speed.

This is scale-up on one persistent Render service, not a horizontally shared
multi-instance worker. Real completion times depend on the provider, the
shot dependencies, the soundtrack length and the Render instance size.
