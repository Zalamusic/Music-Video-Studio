# OBIN singing sync: source audit and owner benchmark

The legacy bridge is not part of this deployed source. Base
`fb75396` (owner page correction) contains no active MuseTalk runtime or SSH
bridge. The managed-only checkpoint intentionally removed it. A shot tagged
visible singing is sent to `fal-ai/ltx-2.3/audio-to-video`: it creates the shot
conditioned with its audio; it is **not** a MuseTalk pass. A non-singing decision
can route to a different model. The rendered file alone cannot identify any
provider; the order's provider receipts and its shot metadata are needed to
determine what was run. The latest audit matched the three receipt outputs to the attached footage: all three were MiniMax H3 Max. See OBIN-PRODUCTION-QUALITY-2026-12-04.md.

## Existing managed production

Every LTX soundtrack window is now decoded and cut on a 24 kHz sample grid and
verified to contain exactly the requested samples before upload. LTX is still
the shipped singing model and no cost/checkout or fresh-generation provider
is changed by this module.

Optional one-time environment switch: `CUTLOOPZ_LTX_VOCAL_STEM_ENABLED=true`.
Leave off by default. On supported non-story productions of 10–60 seconds,
the planner produces one backing-removed vocal stem using existing CPU Demucs
(htdemucs model) and privately caches it by order. Quiet sections guide the
plan; no transcript is assumed unless the existing optional Whisper setup
returns one. Only LTX shots explicitly marked as visible singing receive that
stem. LTX visual-only shots still receive the original window, and assembly
always receives the original full mix. Longer or story-only jobs retain the
existing route. A configured isolation error occurs before dispatch rather
than silently uploading the full mix in place of the promised stem.
Demo/mastering rights remain the artist's responsibility. Isolation may leave
backing vocals or artifacts; manual lead-stem review is essential to the
benchmark.

Enable only on a CPU worker image already set up with version-matched CPU
PyTorch/torchaudio, Demucs, FFmpeg and provisioned htdemucs weights. Use one
CPU separator per server process; never one per shot. No Python/GPU dependency
is added to the default installation. If the Render service is too small or
the optional setup has not been tested on it, keep the production option off.
Use the offline comparison path on a separate CPU workstation first.

## Provider investigation

- [Sync Lipsync 2 Pro on fal](https://fal.ai/models/fal-ai/sync-lipsync/v2/pro):
  `POST https://queue.fal.run/fal-ai/sync-lipsync/v2/pro`, model catalog marks
  commercial use; published $5/video minute. [Async API and schema](https://fal.ai/models/fal-ai/sync-lipsync/v2/pro/api).
  A 3-second isolated lead shot is about $0.25; 15 seconds is about $1.25
  if all of it were eligible, which this clip is not. Commercial terms and
  media rights still apply. Singing quality is unverified.
- [MuseTalk upstream](https://github.com/TMElyralab/MuseTalk#disclaimerlicense):
  MIT code and released models allow commercial use. Upstream specifically
  flags third-party dependencies and contacting HDTF about commercialization.
  Do **not** infer commercial clearance for a third-party wrapper from upstream
  alone. [Replicate community version](https://replicate.com/tmappdev/lipsync_1.5/versions/6eee1dc74fc6418d4f8cfbacb300fd1c936d28361019cd31a80cf57aadc9e08d/api)
  exposes a pinned v1.5 checkpoint via `POST https://api.replicate.com/v1/predictions`
  with the full version digest and `input.version: "v15"`. That model's
  [listing](https://replicate.com/tmappdev/lipsync_1.5) advertises 8× A100 80 GB
  and no measured runtime. [Replicate hardware price](https://replicate.com/pricing)
  is $0.0112/compute second for that class ($0.67/minute of computing, not
  footage). No measured latency or per-clip bill; the community wrapper does
  not document its dependency licensing. Not enabled. Evaluate a provider
  with independently verified v1.5 packaging/terms and a predictable budget
  before spending. The generic fal MuseTalk listing does not establish a
  pinned V1.5 original-video endpoint.

## Owner-only existing-footage A/B (no automatic charge or app route)

Run from the repository directory with current supported Node, FFmpeg,
`flock` and npm dependencies. Work in a private directory, not `public/`.
If you do not already have the time-aligned approved vocal master, prepare a
local candidate from the exported video on a computer with Demucs installed:

    node scripts/obin-lipsync-isolate.mjs /private/original.mp4 15 /private/isolated

This produces `/private/isolated/vocals.wav` with no network inference
submission. Listening review is required before using it as a lead-only stem.
It may not separate doubles or backing singers, and the original production
master will usually provide a better stem.

Example inspection manifest `/private/benchmark.json`:

    {
      "video": "/private/original.mp4",
      "vocals": "/private/isolated/vocals.wav",
      "ownedMedia": true,
      "approvedLeadVocalStem": true,
      "approvedPrivateProviderUpload": false,
      "segments": [
        {"startSeconds": 2, "endSeconds": 5, "onlyVisibleFaceIsLead": true}
      ]
    }

Use only ranges with **one visible face belonging to the singing lead**; mark
them after review. The endpoint is not a target-face tracker and must never
receive ensemble frames. Lead mouth must be visible; skip wide shots,
occlusions, nonperforming/solo-prone bystanders and cut-in/cut-out overlap.
Keep the same source timeline and scene boundaries.

    node scripts/obin-lipsync-benchmark.mjs quote /private/benchmark.json /private/sync-work
    node scripts/obin-lipsync-benchmark.mjs prepare /private/benchmark.json /private/sync-work

Both actions are local. Quote binds exact input bytes, timing, working
directory, model and approved estimated price; these commands show the exact
approval ID and amount in cents. For a genuinely approved paid job, separately
set `approvedPrivateProviderUpload` true and use the server-side `FAL_KEY`:

    node scripts/obin-lipsync-benchmark.mjs advance /private/benchmark.json /private/sync-work APPROVED_QUOTE_ID APPROVED_CENTS

Without exact approval and a verified current provider price, no model
submission occurs. Before submission, only the selected segment and its stem
slice are staged to fal with requested one-hour expiration. fal media can be
accessible by possession of its link; protect it and its private output.
Re-run **the same command, same directory** to poll known receipts. A receipt
failure is never retried automatically. Unknown acceptance stops the test;
reconcile with fal before proceeding. Provider timing and request IDs are
recorded; amount remains an estimate until reconciled with actual usage. A
new job or alternative model requires separate approval.

`corrected.mp4` is an A/B file, not automatic release: unselected intervals
remain original coverage, and the original soundtrack packets are copied.
Check source/corrected with sound at speed and at 0.5×: first consonant timing,
open vowels, closures, held vowels, breaths/ad-libs; inspect facial identity,
jitter, teeth and blend edges, as well as untouched backgrounds. Do not label
the corrected clip professional without comparison. Tests cover media timing,
soundtrack identity, mock asynchronous receipt/restart behavior, pricing
gate and no duplicate submissions; no live GPU job is asserted by tests.

### CPU setup (optional)

The tested local CPU combination is PyTorch/torchaudio 2.6.0, Demucs
4.0.1, and SoundFile 0.13.1. SoundFile supplies the WAV writer when
torchaudio has no FFmpeg backend:

    python3 -m venv .vocals-venv
    export CUTLOOPZ_PYTHON="$PWD/.vocals-venv/bin/python"
    sh scripts/install-cpu-vocals.sh
    export PATH="$PWD/.vocals-venv/bin:$PATH"

The same optional setup can be installed by building the existing Dockerfile
with the build argument `CUTLOOPZ_WITH_CPU_VOCALS=true`. Set
`CUTLOOPZ_LTX_VOCAL_STEM_ENABLED=true` **only after** verifying the venv,
FFmpeg, htdemucs weights/cache and CPU headroom in staging. This optional
image path was not deployed or load-tested on Render. For the documented
owner cut, use the offline CLI even if the production switch is off.

## Pinned MuseTalk 1.5 owner research alternative

For a separately approved research comparison using the same video, lead-only
vocal stem and reviewed frame windows, make a separate private manifest and
work directory. Add these manifest settings:

    "provider": "musetalk-1.5",
    "deadlineSeconds": 60,
    "verifiedReplicateUSDPerComputeSecond": 0.0112,
    "replicateResearchTermsReviewed": false

Only after reviewing current account pricing/terms and approving the selected
private media upload, set the terms flag to true and use
`REPLICATE_API_TOKEN` in the operator shell. Do not add a model or key to the
public Render app. The actual authenticated preflight verifies the model pin
and input schema; account billing rates are **not** inferred from that
endpoint. The adapter is limited to the published rate in this document; a
different account rate or external terms require a fresh review and quote.
Its `Cancel-After` (5–180 seconds, per range) requests a provider-side cancel;
it is not an invoice or binding spend cap. At the public rate, 60 compute
seconds corresponds to $0.672 (displayed estimate $0.68 for one range).
[Replicate deadline billing](https://replicate.com/docs/topics/predictions/lifecycle/)
says an aborted job that never starts is not billed; a started/canceled job
can be billed for work done. A short deadline can also prevent cold workers
from starting. No real processing duration or singing quality has been
verified for this pinned community endpoint.

MP4 and WAV slices are privately staged using the
[Replicate files API](https://github.com/replicate/replicate-javascript#replicatefilescreate).
Those uploads expire after 24 hours per the API docs. Audio and video use
the same frame windows for both providers: 24 fps, integer start and
exclusive end frame, no global duration or tempo change. Quote binds video
and stem bytes, provider/model, deadline, frame windows and work directory;
the source bytes are rechecked before and after preparation. One persistent
paid claim per take plus durable provider receipts prevents repeated paid
submissions on restart. Unknown acceptance still requires owner
reconciliation. Provider compute seconds may appear in the receipt, but
actual costs require invoice reconciliation. This path must not process
public customer productions without a separate dependency and data-terms
review.


### Optional localized single-face crop

For footage that contains other people outside the lead area, specify `crop`
(full-source coordinates) and `mouthPatch` (coordinates inside the crop) on
each selected segment. Both are objects with even integer `x`, `y`, `width`,
`height`. Review every submitted frame; do not use if a second face, lead-face
occlusion, or crossing head can enter the region. `onlyVisibleFaceIsLead`
attests to the actual submitted crop. The benchmark returns only the feathered
mouth patch to the picture, not the entire generated crop. A fixed patch is
unsuitable when the artist moves too far. Review for seams, jaw movement and
true singing accuracy before any promotion. The exact frame and sample
windows, crop and patch positions are bound to the approved quote.
