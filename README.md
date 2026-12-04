# CutLoopz Premiere

**Fine-tuning preparation:** [OBIN-DIRECTOR-TRAINING.md](OBIN-DIRECTOR-TRAINING.md).

**Cinematic build:** See [release and test status](OBIN-CINEMATIC-RELEASE.md),
[singing sync and the owner comparison](OBIN-SINGING-SYNC.md), and
[the real-audio directing preview](OBIN-CINEMATIC-AUDIO-DRY-PLAN.md).

Existing Premiere design, one customer checkout and production path. This archive
contains the application source, locked Node dependencies, CPU-only Docker
configuration, and local validation tests. It does not contain secrets, customer
account data, or model weights.

## Start locally without charges

Use Linux (or WSL) with Node 22.13 or newer in the 22.x line, FFmpeg/FFprobe, Python 3, util-linux `flock` and `getconf`.
From this directory:

```sh
npm ci --ignore-scripts
npm run test:premiere
npm run test:cinematic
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
3. Use your existing Docker Web Service. Linux util-linux `flock` and `getconf` are installed by the Dockerfile. Start command is the Dockerfile default. Render
   supplies `PORT`. Set HTTP health-check path to `/healthz` and use **one
   service instance with a persistent disk**. Both output and customer-private
   paths must be inside the persistent mount (usual existing mount:
   `/app/outputs`). Place any durable model data there too.
4. Set `CUTLOOPZ_APP_URL` to your own HTTPS site origin. Start with
   `ENABLE_PAID_GENERATION=false`, `CUTLOOPZ_LIVE_CHECKOUT_ENABLED=false`, and
   `CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED=false`. Inspect sign-in, uploads,
   account, Cinema, and notification surfaces before turning on billing. Neither
   an HTTP health check nor availability proves live PayPal or fal connectivity.
5. Use the existing configuration entries in `.env.example`. In the Render shell, `node scripts/premiere-preflight.mjs` checks local config without contacting any provider or printing credentials. Configure live
   values only after the owner authorizes live checkout and provider spending.

[Render persistent disk requirements](https://render.com/docs/disks) ·
[Render HTTP health checks](https://render.com/docs/health-checks)

### Production configuration

| Purpose | Required / behavior |
| --- | --- |
| Live video checkout | `PAYPAL_ENV=live`, `CUTLOOPZ_LIVE_CHECKOUT_ENABLED=true`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, and `PAYPAL_MERCHANT_ID` from the same live merchant. If the generic entries are unset, their `PAYPAL_LIVE_*` counterparts are accepted in live mode. Never reuse live credentials in sandbox. |
| Managed providers | `ENABLE_PAID_GENERATION=true`, `FAL_KEY`, `CUTLOOPZ_PRICING_VERIFIED=true` and verified USD costs per five-second clip for the providers you enable. Current conservative floors are $0.46 for `CUTLOOPZ_MINIMAX_5S_USD`, $0.51 for `CUTLOOPZ_LTX_5S_USD`, and $0.53 for optional `CUTLOOPZ_KLING_5S_USD`. Visible synchronized singing needs LTX; a compatible story route can work without it. Confirm current prices before enabling. The worker uses an internal video-render budget per job; it is not a provider account-level spending cap. |
| OBIN enhancements | Set `OPENAI_API_KEY` and `CUTLOOPZ_OBIN_MODEL` for model-assisted planning/review if desired. Without these OBIN uses its built-in directing rules. Additional model calls can have separate costs, outside the video-provider budget. Optional rejected-shot retry uses the same authorized render budget; enable only via `CUTLOOPZ_OBIN_RETRY_ENABLED=true`. |
| Glamour | Optional and separate from video checkout. Configure its `PAYPAL_LIVE_*` credentials plus `CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED=true` and the documented HTTPS return URL matching the dashboard. The supplied design sells fixed-length terms; do not assume automatic rebilling. |
| Notifications | In-app works from the same database. Set `CUTLOOPZ_NOTIFICATION_OWNER_ID` to the owner’s internal account ID for owner alerts, and configure the VAPID trio for optional browser push. HTTPS, an enrolled browser and device permission are required. Mail-related features use the existing configured SMTP or Resend values. |
| Music intelligence | FFmpeg is required. Librosa, CPU genre-model weights, and transcription model weights are optional. See `STAGE6_DEPLOYMENT.md` for model provisioning; keep optional remote model/API keys private. |

Current customer checkout does not need the obsolete
`CUTLOOPZ_CUSTOMER_PILOT_ENABLED` switch. Leave any legacy lab/provider controls
off unless separately using those owner-only tools. Enabling paid generation
while in PayPal sandbox can still incur **real fal costs**; PayPal mode does not
control the fal account. Do not use real provider credentials for a local test.

Sandbox and live orders remain in separate databases. Keep the existing data
paths. The fixed worker uses a Linux kernel lock released when its process dies.
Never remove the `customer-worker.guard` inode. Old worker metadata is replaced
only when it can be identified as abandoned. After a restart, paid or authorized
orders with saved provider IDs can continue; uncertain submissions and unbound
claims go to manual review without another request.

For an ambiguous **legacy** lock only, stop the Render service and inspect using
`node customer-lock-recovery.mjs /app/outputs/customer-private`. Preserve the
database and provider records. Apply recovery only after confirming all old workers
have stopped and reconciling provider requests. See `PREMIERE-RELEASE-CORRECTIONS.md`.

Private owner production does not require PayPal. See
`OWNER-REAL-PRODUCTION.md`; keep normal customer checkout protected.

### Model references

[MiniMax H3 Max reference-to-video](https://fal.ai/models/minimax/h3-max/reference-to-video) · [LTX 2.3 audio-to-video](https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video) · [PayPal Orders v2](https://developer.paypal.com/api/orders/v2)

### Operator sign-off

This release is not deployed. Run the local test suite and consult
`PREMIERE-RELEASE-CORRECTIONS.md` for verified, simulated and unverified paths. Before
public launch, explicitly authorize a controlled merchant checkout, validate the
provider receipts and a full video, and check the live account notifications.
Do not assume club-quality video or accurate lip sync from simulated tests.

### Price tiers and bounded concurrency

| Duration | USD |
| --- | ---: |
| 10 seconds | $5.99 |
| 15 seconds | $7.99 |
| 20 seconds | $9.99 |
| 30 seconds | $14.99 |
| 60 seconds | $24.99 |
| Full length, over 60 seconds through 6 minutes | $79.99 |

Full-length videos are offered in five-second increments. New sandbox and live
orders use the same table; previous orders keep their confirmed price and new
orders preserve eligible rewards. No credits or required membership. Generation
cost inputs and the revenue comparison are in `PREMIERE-RELEASE-CORRECTIONS.md`.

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
