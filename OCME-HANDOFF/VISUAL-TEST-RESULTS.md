# Visual pre-production staging: test results

**129 Node tests on 22.23.5 and 22 Python tests passed.** The standalone V33 audio test passed seven additional assertions. No billable services, account changes, paid generation, remote LLMs or GPU resources were used.

| Suite | Result | Scope |
|---|---:|---|
| Premiere regressions | 20/20 | Existing site/server/API behavior, catalog and production contracts, checkout, delivery, retention, and owner privacy via local/mock fixtures. |
| Cinematic and OCME regressions | 63/63 | Existing music/film director, continuity and model-evidence, quality gates, exact-revision OCME, database reopen and backup. Test-only MuseTalk coverage ran offline; the separate qualification workflow was not touched. |
| Music director regressions | 16/16 | Actual decoded test audio through V33 and advanced feature extraction, owner controls and structured director text using local/mock fixtures. |
| Character and wardrobe bibles | 8/8 | Independent IDs, same-person angles/silhouette, reuse, missing coverage, deliberate wardrobe changes and unapproved drift; metadata tested, not biometrics. |
| Floor blocking and extras | 8/8 | Ramp through stairs to cabin, reciprocal portals, move reset/skips, lighting/axis errors, collisions/contact intent, independent tasks and phase offsets. |
| Contact sheet | 5/5 | Opening/closing poses, room normalization, variable timing, unknown/mismatched states, label escaping and no remote SVG resources; XML parsed. |
| Visual OCME | 3/3 | Real SQLite reopen, exact positive/negative scopes, quarantine counts, no raw research text or customer assets in guidance. |
| Integrated visual director | 6/6 | Real CPU media fixtures through the same planner; strictly validated draft/imported candidate, camera locks, local CLI/SVG, matched model review selection, per-shot re-review scopes, end-to-end action restart blocks. |
| Python | 22/22 | Existing feature pipeline, synthetic genre trainer, research and privacy gates, plus new visual research topic and review-contract tests. |
| Existing V33 test | Seven assertions | Real owned track decoded, BPM estimate 67. |

## Real 60-second song, private CPU rehearsal

The full “I’m A Baddie” 60-second excerpt and one approved reference went through the private **visual** CLI. Its numerical audio backend (local NumPy DSP fallback, not Librosa on this run) and the existing V33 layer identified **66 beat markers and eight acoustic sections**. It proposed **ten contiguous 4–8-second shots**, ending at exactly 60,000 ms. A real SVG contact sheet parsed as valid XML. One photo did not count as verified cross-angle coverage, and a mixed song did not count as an isolated vocal or measured lip-sync. The report correctly requested owner review with no generation. The prior music staging validation documents a separate real Librosa run and CPU Whisper spoken-word fixture; neither a singing ASR benchmark nor real genre/subgenre accuracy is claimed.

## Qualification boundaries

The visual validation above concerns proposed plans, trusted geometry, metadata and fixtures. No provider output was generated or measured. Still open: real multiview and multicamera identity stability, rendered wardrobe and cloth behavior, real visual physics and crowd reactions, finished mouth-to-vocal alignment, transcribed lyrics on actual singing, live model performance, approved variable-duration render/edit and billing contracts, current Render mount/persistence and homepage video playback. Unknown or failed checks remain visible and do not approve dispatch.
