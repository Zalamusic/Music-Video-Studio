# CutLoopz Premiere: OBIN cinematic intelligence release

## Install and preserve the working service

This complete build uses the published `cutloopz-premiere-production-fix`
branch at `fb75396998255ec5d64171e3197a1db236de9be0`, including the follow-up
owner-page fix. Follow README.md, review on a separate branch, and retain
Render's existing persistent disk, database, provider credentials and price
settings. Do not start overlapping workers on the same disk. Use the existing
Render service and Docker entry point. No checkout prices, cloud account
credentials, retention period, payment flow, or provider contracts were changed.
No Render deployment is included. Do not turn on optional features on the live
service before staging them.

## What changes in an actual job

- The owner path no longer depends on the four generic walk-and-gesture chapters.
  OBIN first chooses a visual premise from energy, mood, lyrics where supplied,
  and the brief. It then gives each shot a dramatic purpose, camera coverage,
  motivated light, staging, and a state to carry into the next cut. A new lens
  or angle does not force the literal last frame of the prior shot.
- Lead and supporting character actions, triggers, wardrobe and location continuity,
  visible-face and solo-plate limits, and music accents feed actual provider
  prompts. Explicit style and wardrobe choices remain authoritative. Directions
  about lighting, natural performance, interactions and camera are not model
  outcome guarantees.
- The native analyzer exposes approximate accent and energy evidence. Optional
  Librosa supplies beat candidates; optional local Demucs supplies isolated vocal
  cues. Cuts do not retime visible singing to chase an accent. A matched 24 kHz
  audio window drives each LTX scene; the original music drives the final mix.
  Optional transcription is not a guarantee of song structure, ad-lib, or
  phoneme accuracy. Full independent checks of singing alignment aren't present.
- Local owner feedback reinforces coverage and casting guardrails. Approved,
  rights-cleared research is rescored by genre blend and subject before relevant
  techniques enter prompts. It is retrieval and reviewed empirical feedback,
  not model-weight training. No source is reported as watched from its title.
- The models stay managed. Verified prices and contracts decide which providers
  are eligible. Future matched owner reviews may rank **only** already-compatible
  narrative models. There is no existing 3-per-model benchmark to claim a winner.
- Assembly applies guarded cut timing, limited color trims and fades, and slow
  motion only where footage and continuity constraints permit. The private owner
  summary separates verified decode, resolution and audio checks from sampled
  stills or unmeasured movement, editorial quality and singing. Original mix is
  never substituted for an unverified result. The technical report expires with
  its video.

## Optional CPU and reviewed feedback

`CUTLOOPZ_LTX_VOCAL_STEM_ENABLED` is new, false by default. See
[singing sync setup](OBIN-SINGING-SYNC.md) for the matching optional Docker build
argument and local test. Existing optional research credentials and budget
controls remain; there is no production dependence on discovery or remote model
calls. For a verified owner performance review, files below are optional and
live only in the existing private storage root, never in the website assets.
Want fewer flags? Leave them absent; the built-in rules still apply.

```json
{"version":1,"reviewed":[{"id":"owner-exemplar-01","verifiedBy":"owner-review","genres":["R&B / Hip Hop"],"enabled":["avoidApproachReset","preferSingleLeadPlate","requireDistinctBackgroundActions"]}]}
```

Save this structure as `obin-direction-feedback.json` only for genuinely
reviewed findings. To build `obin-provider-reviews.json`, log one independent,
owner-reviewed render per endpoint, task (narrative, continuity, ensemble) and
format. Example schema only, not evidence:

```json
{"version":1,"reviewed":[{"engine":"minimax","endpoint":"minimax/h3-max/reference-to-video","renderId":"owner-review-example","verifiedBy":"owner-review","format":"vertical","task":"narrative","scores":{"motion":3,"identity":3,"camera":3,"interaction":3,"environment":3,"reliability":3}}]}
```

Use real render IDs, scores 1–5; at least three independent records for each
compared eligible endpoint. Never add mock grades to a production profile.
Keep an experienced human review loop: compare camera geography and motion,
face and hands, wardrobe, pauses, exact consonant closure and vowel timing;
note whether a defect is from a generation model, editing, or soundtrack.
Signed-off research still needs the pre-existing terminal verification process.
One useful published craft reference is [Stéphane Fontaine's ASC interview](https://theasc.com/post/the-film-book/jackie-interview-with-cinematographer-stephane-fontaine-afc/):
camera choices follow what the performance reveals. This is a public text
reference, not a claim to have analyzed the film.

## Evidence and known limits

- Original owner 15-second export: 768×1360, H.264 at 24 fps, original AAC
  soundtrack; frame review confirmed repeated central approach, useful character
  consistency and a section with several visible faces. The file cannot reveal
  which model ran. The deployed source confirms there is no MuseTalk call.
- See the [real-audio dry plan](OBIN-CINEMATIC-AUDIO-DRY-PLAN.md). One standalone
  second-stage sync test does not establish full-song vocal or lip-sync quality.
  It is separate from Render and does not switch the production provider.
- Production acceptance pending: run the new 15-second owner production only
  after an approved exact quote and input selection. At documented floor rates,
  two H3 Max shots and one LTX shot estimate $1.43 before any provider overhead;
  the conservative three-shot budget is up to $1.59 at those rates before an
  optional retry. Actual Render configuration and billing may differ. Do not
  treat these examples as an authorization or actual charge.
- Source audit, code regression, offline real-file audio analysis and FFmpeg
  assembly do not establish creative quality or provider reachability on Render.
  Six-minute test uses synthetic independent five-second plates. No model
  fine-tuning or commercial approval for a hosted MuseTalk wrapper.

### Completed acceptance steps

- From an extracted ZIP with locked dependencies on Node 22.23.5: 20
  existing Premiere regression test groups; 15 cinematic test cases; 5 Python
  research tests. Covered owner authorization and queue replay, payment
  fixtures, persistence, delivery, notification fixtures, what the director
  sends to the model, exact vocal media windows, and local FFmpeg
  integrity checks. No real PayPal transaction or new video scene was generated.
- Actual 72-plate/360-second local FFmpeg assembly: 8,640 frames at 24 fps,
  exact portrait aspect, full decode, intentional silence and sub-bass verified.
  The local synthetic fixture took 70.7 seconds, not a Render or provider SLA.
- Approved existing-footage A/B: one live Sync Lipsync 2 Pro request
  (`fal-ai/sync-lipsync/v2/pro`) for 3.5–5.5 seconds of the original footage
  with the corresponding two-second Demucs vocal slice. fal's live rate lookup
  confirmed $5/video minute, or $0.17 rounded for the approved 2s. No line-item
  charge or exact provider compute runtime was returned; the first 40-second
  polling window was still processing and the next poll retrieved the result.
  No second charge or managed generation request was submitted.
- The live correction returned 48 frames at 24 fps and 434×766. Frame
  comparisons show changes in mouth opening/closure with the sampled face
  and blocking broadly retained. The test input was resized for transfer,
  so full-resolution detail and exact singing timing remain unverified.
  A side-by-side review and 15-second splice preview use the original music.
  These media are delivered privately and not included in the source package.
