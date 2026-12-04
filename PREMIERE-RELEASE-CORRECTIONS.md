# CutLoopz Premiere | consolidated production correction

**Base:** `Zalamusic/Music-Video-Studio`, `cutloopz-obin-production-integration`,
commit `daad31d4053e009901d9af5ad18c58f5e3c9b0b9`. The 488 files in the
previous Zane ZIP matched these files in that commit byte for byte.
Historical nested archives and redundant source backups are not required
for install and are not included.

## One installation

Use the full ZIP as the repository contents in a comparison branch, not as a
blind overwrite of the live branch. Use `README.md`, the Dockerfile, and the
environment template. Preserve the Render persistent disk, private root,
existing customer accounts, sandbox/live SQLite files and provider job records.
Run `npm ci --ignore-scripts && npm run test:premiere` in a Linux checkout
before promoting. No replacement environment secrets are shipped.

On a normal Render redeploy with a persistent disk, Render stops the old
instance before attaching the disk to its replacement. The Linux kernel guard
is authoritative for concurrent upgraded workers. Its inode must not be
renamed or deleted. Diagnostic metadata records PID, Linux start ticks, kernel
boot ID, PID namespace and a unique owner token. The legacy PID-only record on
the old build can be archived automatically when the PID is absent or its
current process demonstrably started after the legacy timestamp. An ambiguous
legacy record fails closed. This migration is intended for a single Render
service with one persistent disk, not concurrent legacy/new services sharing
a filesystem. [Render persistent disks](https://render.com/docs/disks).

On startup, bound orders retain their provider receipts. A clip interrupted
after reserving spend but before a confirmed receipt, an unreadable bound
ledger, or a claimed order without a job ID goes to review, never automated
resubmission. Previously submitted known receipts are polled on the same job.
Do not delete production rows to clear a stuck order.

## Retail and provider economics

| Length | Retail USD | Padded generation baseline at $0.53 per five seconds |
| --- | ---: | ---: |
| 10 s | 5.99 | 1.06 |
| 15 s | 7.99 | 1.59 |
| 20 s | 9.99 | 2.12 |
| 30 s | 14.99 | 3.18 |
| 60 s | 24.99 | 6.36 |
| 360 s maximum | 79.99 | 38.16 |

These baseline estimates are **not provider receipts** or profit forecasts.
One optional retry would add up to $0.53 at these baseline rates when budget
permits. Current padded floors are $0.46 for a five-second MiniMax H3 Max
768p shot with bounded references, $0.51 for a five-second LTX audio-driven
shot, and $0.53 for optional Kling V3 Standard with audio off. Confirm the
exact account rates before enabling. Actual bills, refunds, payment fees,
Render, storage and optional separately billable model services can reduce
margin. At these floors no approved tier is underwater on base video generation
alone, but 6 minutes carries the most absolute generation cost. If configured
rates make a route unaffordable, the app rejects or offers an available style
before taking payment rather than changing retail prices. Live/sandbox prices
come from the same server catalog; older order totals are unchanged.

Model and merchant references: [MiniMax H3 Max](https://fal.ai/models/minimax/h3-max/reference-to-video),
[LTX 2.3](https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video),
[Kling V3 Standard](https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video),
[PayPal Orders v2](https://developer.paypal.com/api/orders/v2).

## What still requires the deployed service

- A real Render redeploy using the existing persistent volume. Checked locally
  by launching, stopping and restarting a Node service and migrating a stale
  PID-1 sentinel. This does not verify Render access or deployed configuration.
- Verification with the actual PayPal sandbox merchant, fal key, project balance
  and account rates. The workspace has no provider, Render or PayPal credentials.
- One explicitly approved 10-second real owner test using authorized audio and
  reference media, then visual checking in Cinema. To exercise lip sync, select
  Performance & Storytelling with an unmistakably vocal excerpt and configure
  both a story provider and LTX. Start with a quote, not a paid run; a $2 owner
  ceiling is enough for the illustrated two-shot baseline with no extra paid
  model passes. Confirm the actual quote before approving.
- Read the provider billing record to confirm the charge. Local tests cannot
  measure real generation time, lip-sync accuracy, or cinematic realism.
- Browser sharing uses the device share sheet where supported or download and
  upload to the selected platform; it does not publish without user action.
  Real push delivery requires device enrollment and configured VAPID keys.

This release does not introduce 30-minute production, mandatory membership,
credits, or GPU infrastructure. No live checkout, provider generation or
deployment was performed during this repair.

## Local release validation

- Node 22 release suite: 20 passing tests covering HTTP boot and restart,
  SIGKILL and reused-PID worker locking, account persistence, owner-only quote
  and approval without PayPal, customer PayPal verification and receipt
  deduplication, managed-provider routing with fixture responses, image/audio
  intake and budgeting, concurrent job scheduling, delivery/expiry, Glamour,
  notifications, and OBIN guardrails.
- A 393 px Chromium check exercised the split direction/style controls, exact
  new duration/price options, mock payment and receipt display, saved data
  after refresh, and the separate free evaluator. No PayPal network calls.
- Current max is 360 seconds in the plan and quote path. No live six-minute
  render, long-form quality benchmark, hosted push, or social posting was tested.
