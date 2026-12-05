# OCME V2: Advanced Cinematic Intelligence

## Start now, without provider credentials

From the extracted source root, run the following on Node 22. It is a no-pay local prompt preview, has no network call, and does not create an OCME database. The preview uses the preloaded curriculum immediately; normal website behavior remains explicitly gated.

```sh
node scripts/ocme-manage.mjs preview OCME-HANDOFF/V2-PREVIEW-FIXTURE.json
```

For the existing private staging service only, use `CUTLOOPZ_OCME_MODE=shadow` first (retrieve, log only compact decisions, change no provider prompt), then `apply` for the approved comparison. Default remains `off`. Keep paid generation disabled during dry testing. This ZIP does not create or run a service and must not replace CutLoopz production yet.

See [V2-REFERENCE-LIBRARY.md](V2-REFERENCE-LIBRARY.md). Use `node scripts/ocme-manage.mjs reference-catalog` for 14 local structured references and study assignments. The catalogue is metadata only and grants no crawl, media import, reuse or training permissions.

## Implemented, with limits

- **Education:** 79 original structured craft cards across 11 areas, indexed by normalized scene cues and semantic applicability. Separate original 16 V1 records retained for compatibility and prior reviewed suppressions. Craft is not labeled empirically proven. See [V2-CURRICULUM.md](V2-CURRICULUM.md).
- **Intent and prompt reconstruction:** joins the complete existing brief/shot plan, explicit negatives and locked constraints, multiple genre signals, scene phase, movement, framing, locked camera and approved cast/singing. Requires a primary knowledge anchor and a second contextual fit, then ranks by scope and diversity. Keeps the approved prompt byte-for-byte as its first block; adds only a bounded execution block and falls back to the original on overflow, no fit, exact artist direction, or unavailable memory. This is deterministic structured interpretation, not unrestricted language understanding or fine-tuning. No archive prompt is used verbatim as shared advice.
- **Production planning:** linked timeline of existing approved scenes, story phase, approach/carry-through/edit boundaries, vocal windows, repeated-action risk, and background roles with cue gaps. An actionable ensemble note asks existing extras to avoid synchronized behavior without inventing cast, story or a new camera shot. Works with the existing coverage planner rather than emitting disconnected scenes. It cannot guarantee generator motion or consistently eliminate every NPC-like output.
- **Endpoint profiles and routing:** distinct MiniMax reference, Kling first-frame, and LTX audio protocols. Unknown endpoint is not dispatched. Human-approved exact version evidence can influence a close eligible narrative route decision by at most 0.35 each. Budgets, verified readiness, existing conditioning and singing policy still win. No automatic model switch was made to production.
- **Evidence and learning:** all eight actual owner nightclub prompt/settings records preserved without assets or URLs. A narrow, generalized one-production club pattern is available for matching scenes, not a universal proof. Earlier exact production records and failure/holdout notes are retained. Existing technical checks, source reviews and video assembly feed tenant-private outcome codes and a bounded `tenant-summary` for operator review. Static/dark spans are observations, not rejection triggers. No auto-promotion; proven/failed records require independent approved evidence, and promising/research/deprecated records remain separate. No all-customer pooling, corpus training, or public access to private data.
- **Research:** existing scoped pipeline can opt into quarantine import from its own approved local rights-checked export. Links/quoted research do not become prompt text and the new version schedules no research itself. Current permission, scope, quota and existing research restrictions remain in place.
- **Persistence:** selected SQLite/WAL on one confirmed same-host persistent Render mount, in the same private customer root, preserves the existing V1 DB. Isolated processes exercised restart and a source replacement on the same volume, plus backup and restore. Actual Render persistence is **not verified** because this handoff did not deploy or inspect the live mount. Move to managed PostgreSQL only if the workload needs multiple machines, centralized recovery, or justified search expansion; pgvector is optional after retrieval evaluation. See [V2-PERSISTENCE.md](V2-PERSISTENCE.md).
- **Rendering limits:** no new paid or GPU tests, no real-generation quality gain claim, no added temporal face/physics analyzer or phoneme lip-sync validator. Existing verification and sampled visual review still have their original detection limits. A matched, independently graded render remains a separate approval gate.

## Before any deployment

Use the actual Render mount and restart/upgrade checklist in V2-PERSISTENCE. Keep mode off until the shadow comparison is accepted and the owner approves release. Restore the exact excluded homepage video before a complete website deployment, confirm the recorded checksum and playback; poster and markup are preserved here. No Media API activation, RunPod submission, private repository authentication, or MuseTalk workflow changes were performed.

Exact checked-in baseline, latest prior complete local source and changed files appear in `provenance.json`. All files form one source tree, not a set of patches. Never copy the accompanying owner-only evidence into a public project or knowledge corpus.
