# OBIN production quality correction
Base: GitHub `cutloopz-premiere-obin-director-ready` at
`b882fc29a87d346dc0616d1ea5ac650fb1b65f2f`. This ZIP is for installation
and staging review. It does not deploy a new live provider automatically.

## Actual execution: latest 15-second “I'm A Baddie”
Read three successful receipts from the connected fal account, then
matched each returned provider video against the attachment after grayscale
normalization and downscaling. The best median frame correlations were 0.9726,
0.9706, and 0.9752, at exact starts of frames 0, 120, and 240. This is source
attribution, not a creative or lip-sync quality score.

| Attached timeline | Executed endpoint | Retained requested duration |
| --- | --- | --- |
| 0–5 s | `minimax/h3-max/reference-to-video` | 5 s |
| 5–10 s | `minimax/h3-max/reference-to-video` | 5 s |
| 10–15 s | `minimax/h3-max/reference-to-video` | 5 s |

All three recipes have a text prompt and image references, and no uploaded vocal
input. No LTX, MuseTalk, or Sync Pro output was used to render the delivered
picture. This rules out bad LTX performance on this specific export. It does
not establish why the order opted out of a planned singing shot (style, vocal
evidence and runtime configuration must be read from the private order).
Provider billing line items were not accessible. Do not calculate historical
actual charges from capacity reservations, inference times or posted catalog
rates.

## What changed
- Owner audit badges distinguish planned and receipt-backed model endpoints,
  including legacy MiniMax runs. A ready video with no audio-driven performance
  does not get a singing completion claim.
- OBIN plans a single lead performance plate when the selected style is Auto,
  there is sufficient measured vocal evidence, and LTX is eligible under the
  existing budget. It does not force vocals into Story, create lead vocals
  from a beat grid, or silently drop a planned performance in the optional
  cloud director. For an intentional mix of singing and story, select
  **Performance & Storytelling** and verify the owner shot list before spending.
- OBIN now chooses a motivated reaction close-up from an already established
  guest in suitable non-singing coverage. It returns the lead to the same mark,
  distinguishes independent reactions, and uses actual music energy changes
  and beat cues to motivate choreography without retiming songs or singing
  shots. No new GPU, payment, retention, delivery or hosting dependency.
- Owner-only offline lab has both postprocessors. A reviewed single-face
  crop can be specified for crowd scenes. It uploads the crop with exact
  isolated vocal samples and composites a feathered lower-face patch back into
  the unchanged timeline. The source file is never modified. The tool verifies
  identical soundtrack packet hashes and decoded length. Group safety comes
  from reviewing all submitted frames, not from the provider knowing whom to
  correct. Each paid take requires its own approval and durable receipts.
- Evidence in `obin/evaluation/baddie-2026-12-04.holdout.json` is held out from
  fine-tuning. Nothing was trained. Review on another song before claiming
  generalization; don't add 'Baddie' or related renders to the training split.

## Baseline, costs, and acceptance
- Supplied media: 4,385,878 bytes, 774×1376, constant 24 fps, 360 frames,
  15.000 seconds video. The phone MP4 has the same audio and video packets.
  An original 9.78 MB master was not supplied; no attempt was made to
  overwrite or reconstruct it.
- Ran Demucs 4.0.1 / htdemucs locally. The aligned stem has 661,500 samples
  at 44.1 kHz. Vocal-energy analysis found a sustained active region at about
  6.5–10.7 s. Separation does not certify lead-vs-doubles or lyric timing.
- Same-footage test window: frames 156 through 195, 6.500–8.167 s at 24 fps.
  All 40 cropped frames were inspected for other faces. The uploaded stems
  must be approved and the crop confirmed still suitable if inputs change.
- [Sync Lipsync 2 Pro](https://fal.ai/models/fal-ai/sync-lipsync/v2/pro):
  fal pricing endpoint returned $5 per video minute; 40 frames ≈ $0.14
  rounded up. [LTX 2.3 audio-to-video](https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video):
  fal pricing endpoint returned $0.10 per second; $0.50 base per five-second
  take, not a prediction of billed rounding or add-ons. LTX regenerates
  picture; it cannot be rerun as a same-footage test under the directive.
- [Replicate pinned MuseTalk 1.5](https://replicate.com/tmappdev/lipsync_1.5/versions/6eee1dc74fc6418d4f8cfbacb300fd1c936d28361019cd31a80cf57aadc9e08d/api):
  version and `v15` schema verified from provider docs. A 60-second
  [deadline](https://replicate.com/docs/topics/predictions/create-a-prediction)
  at the published [hardware rate](https://replicate.com/pricing) of $0.0112
  per compute second estimates $0.68 for one range, not guaranteed billing
  or runtime. Paid account, wrapper data/usage terms, and commercial
  dependency clearance must be checked before use. Candidate not enabled
  in the customer or owner generation engine.
- No paid benchmark, provider asset upload or deployment in this package's
  validation. Before promoting a provider, compare the same crop and audio
  across each provider at normal and half speed. Mark exact timestamps for
  missed consonant attacks, vowel shape or sustain, and mouth closing.
  Check lead identity, eyes, head motion, seam and untouched guests.
  Record billed amount separately from computed estimate and implementation
  tests. A technical pass is not a singing-accuracy pass.

## Install and test
Use Node 22 (>=22.13), FFmpeg/FFprobe, and the existing Render disk and
environment. Install with `npm ci`, then `npm run test:premiere` and
`npm run test:cinematic`. Keep the existing paid-production configuration
and secrets on Render; no new required variables. Optional offline
MuseTalk benchmark reads `REPLICATE_API_TOKEN` only where run, not on the
website. See `OBIN-SINGING-SYNC.md` for the private benchmark workflow and
`.env.example` for the optional local vocal stem. Do not delete the persistent
worker guard or replace its storage. No databases, keys, or media are included.

### Validation performed
Clean archive extraction, Node 22.23.5 and FFmpeg 7.1.5, clean `npm ci`.
`test:premiere` passed 20/20 and `test:cinematic` passed 24/24.
The suite exercises local HTTP, review and receipt permissions, worker and
order idempotency, test payment paths, production routing, held blocking,
and real FFmpeg assembly with test footage. Remote benchmark transport
tests use fixture responses. The local Demucs stem and all 40 source crop
frames used the actual attachment. No live Render redeploy was performed.
