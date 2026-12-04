# OBIN director: fine-tuning preparation, not a trained model

## What ships now

The current owner OBIN uses the local director. This release does not replace
it and does not fine-tune or alter LTX, MiniMax, or the other media models.
It adds a guard to the optional cloud director **before it can dispatch paid
generation**. A candidate can't introduce visible singing outside the local
plan's permitted windows, stage featured extras in the vocal shot, select a
non-audio-driven singing model, use unreadable vocal framing, or repeat the
same exact adjacent action in OBIN-directed narrative coverage. The working
local director takes over when a candidate fails. Intentional repetition in
an explicitly artist-directed brief is not blocked by the repeat rule.

These are plan checks, not proof the rendered performers will follow their
direction. The sampler, lip-sync model, assembly and human visual review are
separate layers. No model or system can be made mistake-proof by training.

## What the director should learn

Train on **rights-cleared, human-approved brief → approved structured shot
plan** pairs, not on arbitrary video uploads and not on every output. Record
the reason for each change. Keep failed plans as grading examples, not as
positive targets. One edited song can suggest many useful corrections, but
multiple versions of that song belong in only one split.

Keep the public 15-second Baddie profile in final acceptance only, never in
training or tuning-time validation:

| Complaint or example | Planner check | Rendered review |
|---|---|---|
| Every shot walks toward camera | Distinct objective and action across consecutive shots | Read the action without resetting from one cut to the next |
| Lead sings on a wide/multiface setup | Known vocal window, readable mouth, no featured extras, audio-driven route | Scrub the lips on closures, sustained vowels and rests against the original song |
| Distracting NPC movement or twin extras | Distinct cast actions, triggers and reactions | Check collision, eye focus, clones and whether any extra mouths the lead’s lyric |
| Wardrobe or lighting jumps | One look and physical geography unless motivated | Face, clothing, prop position and light direction stay anchored |
| An edit hides a vocal error | No approved visible vocal is retimed in the edit | Hear the original mix and inspect the actual sync; compare at normal and half speed |

Create examples from unrelated rights-cleared songs: an instrumental that
must never sing; an exact artist brief with no extras; energetic ensemble
dancing with a separate solo performance plate; a quiet section that
motivates a held close-up; a planned wardrobe change; and a late vocal entry.
Mix 10-, 15-, 30- and 60-second cases. Use separate songs for validation and
several untouched songs for final acceptance.

## Safe, local dataset preparation

The input is private JSONL. Each line is a review record with:
- `id`, `songGroup`, `split` (`train` or `validation`);
- `verifiedBy:"owner-review"`, `rightsCleared:true`, `trainingRights:true`,
  set only after a human approves both the plan and the use of that data;
- `brief`: `genre`, `mood`, `goal`, `creativeDirectionMode`,
  `productionStyle`, `format`, and `timeline` with
  `{startSeconds,energy,allowSinging}` for each five-second slot;
- `approvedBeats`: the full OBIN direction object’s `beats` array from an
  approved plan, excluding media references. See `validateDirection` in
  `intelligence/obin-director.mjs` for the exact beat contract.

```sh
node scripts/obin-prepare-training.mjs /private/reviews.jsonl /private/new-dataset
npm run test:cinematic
```

The exporter validates the beat schema, visible singing, creative mode, and
song-group separation. It requires 50 training and 10 validation rows as a
starter threshold, not proof of a sufficient dataset. It writes text-only
`train.jsonl` and `validation.jsonl`; it does not send files anywhere.
Do not embed song lyrics, artist names, or copyrighted material in text unless
approved for this training purpose. The explicit review matters: pattern checks
are not a privacy or licensing certification. For a first training run, use many
different tracks, not 50 near-duplicates.

## Actual model training and promotion

I would keep the current production model and run a separate, text-only
LoRA trial on [Qwen3‑8B](https://huggingface.co/Qwen/Qwen3-8B) using a private
[Hugging Face Jobs / TRL environment](https://huggingface.co/docs/trl/jobs_training),
not Render. Train against the exported assistant targets; validate separately.
Record the exact base weight revision, dataset hash, package versions and
training parameters, along with the adapter. Run an initial one-hour timeout
after checking the [official rates](https://huggingface.co/docs/hub/jobs-pricing)
and available memory. The listed A10G-small compute is $1/hour; one hour is a
$1 compute illustration, not a quote for successful training or hosted
inference. No training or inference charges are included or authorized here.
[OpenAI supervised fine-tuning](https://developers.openai.com/api/docs/guides/supervised-fine-tuning)
is winding down; do not add another production dependency on a retiring base.

The exported text format is a starter. Before switching any traffic, wire the
candidate into the same validated JSON contract in staging and benchmark it
against the existing OBIN, with no media generation or rendering enabled
during plan evaluation. Require zero hard-gate failures on untouched briefs.
Then get independent, blind review of approved matched renders: grade
direction, continuity, identity and singing separately, and keep the current
model if any critical domain regresses. Final acceptance should see the exact
footage and soundtrack. Route the candidate as opt-in and preserve the old
director as rollback. No private dataset, hosted adapter, or promoted model is
shipped in this ZIP.
