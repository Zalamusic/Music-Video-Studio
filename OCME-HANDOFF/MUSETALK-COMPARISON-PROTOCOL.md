# MuseTalk 1.5 versus the locked Sync Pro baseline

**Outcome: Sync Pro baseline measured locally. MuseTalk not run or qualified.** The comparison engine does not call either service, launch a GPU, upload, retrigger a job, or approve a release. The original fixture/media and processed reference stay out of the source ZIP.

## Reproduce the local baseline

Use the separately approved 462,245-byte fixture archive, SHA-256 `12a41ab7bc6a0a84776f36f6459752690f46d6b39726d71b23ee895bdb5c9031`. Extract it into a mode-0700 canonical, private local folder and set the extracted media and local JSON manifest to mode 0600. Do not substitute similarly named outputs from other attempts. Do not include raw member paths, images or audio in shared logs.

| Exact member | SHA-256 |
| --- | --- |
| `original.mp4` | `b0b8d1daaeb68c9290f113a1eb41f8ac0051dc1f2d683fe338442f4d9c73cff6` |
| `demucs-lead.wav` | `9ed217c8a19f3b93aa30105e4c62709698cd651ef264bf60dc094fdb2e583e17` |
| `syncpro-raw.mp4` | `c2f094e50a49a3895ee02f0ba7393294d800dca9b5a74f0513db624308380a05` |
| `original-soundtrack.flac` (listening reference only) | `004de8d0772931aae4cf1ab0a4294138942c4fb034cb66729b31196ad1d4b534` |

If the original 15-sec source and the existing mouth-only Sync Pro composite are both separately available, add their exact SHA-256 values: original `87077dec379423af37bb25f81c77b766029b4e23dd1873815d644f1be5e23220`, Sync Pro composite `eee53e4da1bbcd53feedf6abb0d47d1571388d3080f1d77402c88b0fa835977e`. The standalone stems or the candidate's returned audio are not a substitute for original program audio.

Run `node scripts/obin-lipsync-evidence.mjs /private/compare.json` with Node 22 and the pinned FFmpeg runtime. Put the manifest in the same private root as the members. Each video/audio spec is `{"file":"/private/exact-member.ext","sha256":"the-verified-hash"}`. The manifest contains:

- `root`: absolute canonical private folder; `original`, `candidate`, and `vocal`: the three exact input specs.
- `window`: `{"startFrame":156,"frames":40}` (zero-based, ends at frame 196 exclusive).
- `regions`: `{"mouth":{"x":80,"y":142,"width":122,"height":104},"upperFace":{"x":17,"y":18,"width":180,"height":113}}` in crop pixels. The mouth rectangle includes some lower-face/jaw pixels; it is not a segmentation proof.
- Optional `full`: `original` and `candidate` specs for the full-frame clips above; `frames:360`; `mouth:{"x":136,"y":310,"width":122,"height":104}` in full-frame pixels.

## Measured exact Sync Pro result

- Both crop pictures decoded to all **40** frames at exactly **24 fps**, 210×252, with each decoded timestamp on-grid. The WAV decoded to **26,667 samples at 16 kHz**, equal to the nearest sample count for 40 frames. This establishes matching lengths and clocks, not whether a phoneme matches the visible mouth.
- The median upper-region luma correlation over 34 interior pairs peaked at **0 frames (0.997140)**; values at ±1 frame were about 0.963. This supports broad upper-picture frame correspondence. It does not distinguish identity, facial expressions or vocal alignment.
- Raw crop median per-frame luma MAE on an 8-bit scale was **5.680722** in the lower-face rectangle versus **2.247614** elsewhere. In the *existing composite*, after downsampling and widening the rectangle by two comparison-grid pixels, the corresponding medians inside the time window were **3.262673** and **0.446781**. Outside the time window, the exterior median was **0.488294**. These are compression-sensitive differences, not a proof of unchanged surroundings/background.
- The original and existing 15-sec composite both decoded **360 frames at 24 fps**. All **705 original audio packet payload hashes and packet timestamps** matched in the composite. That is original program-audio preservation for this fixture, not a guarantee for any returned vendor file.
- I visually spot-checked crop frames 6, 16, 26 and 35 side by side. Head orientation and the broad eye area appeared similar in those stills. The mouth shape visibly changed; near frame 26, the comparison showed a more open mouth where the original was near closed. The lower-face edge looked softer on some samples. Still frames do not establish whether that change is correct, whether expressions are preserved during movement, or whether nearby people elsewhere in the frame are unaffected.

## One-run comparison, when independently authorized

1. Stop unless the service provides the previously required enforceable all-in $1 stop for the isolated L4 run, private access to the pinned image and permission for these exact crop/audio bytes, with no automatic retry. A quote, transfer or GPU task is not part of this evaluation helper.
2. If authorized and run, label the output with its exact digest and receipt. On the same approved 40-frame window, run this evidence helper against the original again. Compare both resulting reports. Hold any wrong duration, shifted/non-monotonic frame clock, geometry mismatch, missing aligned input, broken original audio or material out-of-mask change. A more concentrated difference is not automatically a better sync.
3. Watch the full window at normal speed and scrub frame by frame with the original soundtrack. Listen for clear stressed syllables, attacks and visible closures (M, B, P where actually present); inspect mouth/teeth/jaw naturalness, seams, stable nose/eyes, blinking, facial expression, head movement and background faces. Record concrete frame/clock observations and any unclear words. Confirm no other visible subject is inside the applied patch and inspect at least one cut boundary on both sides. Keep unrelated assets and shots untouched.
4. If phoneme alignment, expressions, identity appearance, small-mask confinement or overall preference are ambiguous, do not promote either result. Record the hold or targeted, separately authorized correction. The 40-frame clip cannot qualify for other angles, other songs or the entire production.

The five Node 22 tests use only local synthetic FFmpeg fixtures. They validate measured clock/packet change, changed-byte and timing refusals, short stem and overlapping ROI refusal, and rejection of equal-length replacement audio. This does not imply provider accuracy.
