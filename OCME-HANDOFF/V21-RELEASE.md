# OCME V2.1 staging release

This full CutLoopz staging candidate supersedes the V2 ZIP. It includes V2's 79 craft lessons and 14 public references. Keep the archive private: the owner handoff includes original production evidence for the previous nightclub cut. No customer media or generated videos are bundled. This archive does not include or change the separate MuseTalk worker, billing settings, or qualification run.

## Prompt reconstruction

The existing approved job supplies the adjacent shot context. For a continuous action, OBIN requests the preceding end state and avoids replaying entrances. For an approved flashback or wardrobe/location change, it respects the cut instead of inheriting incompatible state. It acts on explicit shot-local restrictions without pasting neighboring shot prose. Where a conflict is detected, it leaves the approved prompt untouched and records a review flag. This is bounded editorial logic, not general natural-language reasoning, a render quality guarantee, or an automatic rewrite of the customer's approved plan. No new shots, characters or provider requests come from this logic.

`CUTLOOPZ_OCME_MODE=off` remains the runtime default; `shadow` leaves provider prompts byte-for-byte unchanged. `apply` adds only bounded execution notes to a supported, approved plan. Exercise these modes in staging only. The CLI `node scripts/ocme-manage.mjs preview <local fixture JSON>` can take the existing `job` and zero-based `shotIndex`, and runs without credentials.

## Research

The existing OBIN research engine continues to discover and export within its authorized scope. New reference findings are study-only by default; this release initiates no live research jobs. Public access alone does not authorize reuse. Review an export offline with `python3 -B -m obin.ocme_research_contract EXPORT.json`. A private operator manifest for the exact source and record fingerprint must confirm the reuse rights, independent evidence and no customer material. The automated bridge checks `OBIN_OCME_OPERATOR_REVIEWS` when the previous opt-in flag is enabled. For a manual staging import, use `node scripts/ocme-manage.mjs import-research EXPORT.json PRIVATE-OPERATOR-REVIEWS.json` with the canonical private root configured and Python 3 available. Do not supply externally generated operator manifests. The gate never sends raw source prose into prompts. Cleared candidates are placed in SQLite quarantine only; they cannot promote a directing technique or affect providers without the separate production-evidence review.

## Permanent memory

The prior canonical SQLite/WAL layout is unchanged. The operator-only command below examines the ledger's actual schema and integrity, safe paths and WAL, and whether reviewed shared knowledge matches a separate protected SQLite backup. It prints neither raw records nor private filesystem paths. A provider restart/redeploy is not implied by a passing local check. Run it before and after an explicitly approved staging restart using a sealed backup and the independently verified Render mount. Empty evidence does not prove learned knowledge survived. Back up via SQLite; do not copy a live WAL database with ordinary file copy.

    OCME_EXPECTED_MOUNT=/verified/staging/mount node intelligence/ocme-v2/memory-health-v21.mjs /canonical/staging/private /separate/sealed/backup

See V2-PERSISTENCE.md for setup/restore and V2-RELEASE.md for the unchanged homepage showcase restoration gate. Do not deploy this candidate or substitute footage automatically.
