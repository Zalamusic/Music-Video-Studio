# OCME V2 storage decision and deployment gates

**Use SQLite for this staging candidate, only on a verified Render persistent disk owned by one service instance.** This is the least disruptive path: it retains existing approved knowledge and does not change CutLoopz's storage architecture or require a database purchase. The preloaded library is versioned source; learned records live in `obin-cinematic-memory-v1.sqlite3` under the customer-private root, not in the release tree. The existing customer-private path override is `CUTLOOPZ_CUSTOMER_PRIVATE_ROOT`; otherwise the app uses `customer-private` under `OUTPUT_DIR` (default `/app/outputs`). Don't move the existing customer root or change Render configuration just to try OCME. Private QA summaries are bounded and tenant-scoped; the SQLite file/backup is still sensitive and must not be attached to tickets, source ZIPs, or web-accessible storage. Seven-day private observations are not permanent shared rules.

| Option | What it gets us | Decision |
| --- | --- | --- |
| Existing SQLite on a same-host persistent disk | No additional database service; existing scoped tables and operator review; straightforward online snapshot and rollback rehearsal. Render's disk is single-instance and takes away zero-downtime deploys; WAL requires same-host access and a private writable directory for sidecars. | Ship this adapter only; block enablement if disk durability, single instance or permissions cannot be verified. |
| Managed PostgreSQL with optional pgvector | Separates app lifecycles from data; supports concurrent workers and stronger database-level isolation with restricted roles and row-level security. Managed backups and retention must be checked for the specific plan. Render supports the `vector` extension; it improves nearest-neighbor retrieval, not data durability, authorization or source quality. | Next step when multi-instance workers, independent app deploys, or measurable retrieval gaps justify a migration. Not implemented, provisioned or required by V2. |

If migrating later, move the structured registry and exact provider/revision/task filters first. Use separate shared/tenant tables, non-owner app roles, fail-closed tenant scoping and negative cross-tenant tests before cutover. Backfill IDs, evidence links and classifications from an encrypted snapshot and compare scoped counts and query outputs without exporting customer prompts. Add vectors only to approved shared knowledge after offline relevance and creative-intent benchmarking. Take (and restore-test) a backup before migration; retain a tested rollback plan.

## Reproducible offline proof

```sh
node --test test-ocme-v2-persistence.mjs
# Optional: exercise an actual earlier release, not just two V2 copies:
OCME_PREVIOUS_RELEASE_ROOT=/path/to/previous-release node --test test-ocme-v2-persistence.mjs
```

Locally passed with Node 22.23.5 / SQLite 3.54.1 and an earlier OCME V1 release as the writer. A separate child process read the approved scoped rule and isolated observation after process termination. The earlier release tree was deleted and the candidate release installed to a different temporary path while retaining the separate volume. The candidate saw the same rule only for the matching model revision and did not return tenant A's observation to tenant B. An online SQLite backup restored to a separate directory passed integrity checking and the same behavior checks. No paid resources or requests were used. This is a filesystem lifecycle simulation, not a live Render restart, deployment, load test, or proof of the current Render mount. Re-run against the final release and target Node build before promotion. Do not file-copy a live WAL database without its WAL; use SQLite's online backup API for a consistent snapshot. Store encrypted snapshots outside the web root with restricted access and policy-aligned retention.

## Release gates (after separate authorization; no production changes now)

1. In the existing service, verify the reported commit and active private-root setting against the Render dashboard. Confirm its canonical path sits under the **attached persistent disk mount**, that exactly one instance accesses it, and that neither parent folders nor database files are exposed via static routes. A directory being present/writable is not evidence of a persistent mount. Avoid manual API tokens or secrets in logs or files in the archive.
2. On an approved staging instance with the same disk layout, use a synthetic rule/event sentinel (no customer media) and capture scoped retrieval before and after both a true restart and a deployment of a replacement build. Confirm same-volume reuse, unchanged classification, wrong-revision rejection, tenant isolation, and an independently restored protected copy. Gate deployment on all checks. If no durable mount or staging access is available, leave OCME application disabled; never silently enable with ephemeral storage.
3. The Android ZIP excludes `public/cutloopz-showcase-loop.mp4`; `public/customer.html` still references it and the poster is preserved. Do not deploy a direct ZIP replacement as though the complete homepage assets were included. Keep the existing tracked video when overlaying the source, or recover the video from the recorded release asset and verify it before pushing/deploying:

   ```sh
   test -f public/cutloopz-showcase-loop.mp4 &&
     printf '%s  %s\n' '4c5d83d86beb30ea3e4c0ae78200b0fffc579e3c0be496e1845a6ef7c7bc9b60' 'public/cutloopz-showcase-loop.mp4' |
       sha256sum -c -
   ```

   If that fails, stop and recover the authorized asset; do not swap in another file or remove the homepage source. Confirm staging serves both the video and poster from their current URLs, reports `video/mp4` for the loop, and displays the poster and plays the muted loop on Android. The asset digest comes from the earlier candidate provenance; this intentionally excluded file wasn't copied into V2.

References: [Render disk persistence and caveats](https://render.com/docs/disks), [Render-managed PostgreSQL extensions](https://render.com/docs/postgresql-extensions), [SQLite WAL limitations](https://sqlite.org/wal.html), [SQLite Online Backup API](https://sqlite.org/backup.html), [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
