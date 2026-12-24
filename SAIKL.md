This fork runs the Saikl web analytics at analytics.saikl.uy (Vercel project saikl-analytics, production branch saikl).
The saikl branch is pinned to the Umami release tag v3.5.0 plus vercel.json and this file. To update Umami, merge a newer release tag into this branch.

This fork also observes the primary and optional replica pools in `src/lib/pg-transfer.ts`. Sum `pg_transfer` log deltas by UTC hour, service and source. Bytes include initial Postgres messages and subsequent decrypted protocol traffic. Commands count successful command completions. TLS framing, failed connections and unsent deltas on suspended functions can cause differences from the provider meter. A nonzero unsupported count indicates incomplete coverage.

To check locally, generate the Prisma client, start disposable TLS Postgres on 127.0.0.1 port 56172 with a test role named fixture and a certificate valid for that IP. Set NODE_EXTRA_CA_CERTS to the test CA path. Run `pnpm exec tsx scripts/check-pg-transfer.ts` and repeat with `--replica`. Both pools target the same local instance. The check never runs migrations.
