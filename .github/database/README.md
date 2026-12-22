# Production database releases

The Pages workflow runs checks, builds the artifact, runs the database job, then publishes that artifact. Only main in this repository can run the database job. GitHub environment supabase-production must allow only the main branch. Protect writes to main and review workflow and SQL changes as privileged code.

## Setup

In the supabase-production environment, add the Actions secret SUPABASE_DB_PASSWORD with the raw database password for this Supabase project. Do not use a browser key, service role key, connection string, or personal access token. Run the Pages workflow manually on main to verify connectivity. A manual run applies pending SQL too. No password is required for ordinary pushes while there are no automated migrations. Missing credentials otherwise fail the release.

The job uses the project's PostgreSQL session pooler over verified TLS. The public CA comes from https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt and expires in April 2031. Validate the replacement against Supabase before rotating it. The database password is provided only to the migration step. Never add it to application environment variables, logs or repository files.

## Adding a change

1. Add a UTF-8 file such as supabase/migrations/20270102163000_add_service_index.sql with a unique UTC timestamp later than every prior automated migration. Use lowercase letters, digits and underscores for the description.
2. Test on a disposable database. Use schema-qualified SQL. No transaction boundaries, psql commands or operations requiring execution outside a transaction. Keep migrations backward compatible because the previous frontend remains live until Pages succeeds.
3. Review and merge to main. The database job checks all files on each run. It processes pending changes and their checksums in a single locked transaction. If it fails, inspect the Actions log, fix the unapplied migration and rerun. If only Pages fails, retry without reverting the database. For a change already applied, add a new corrective migration.

The 13 entries in manual-baseline.json were present at cutover. They are frozen and skipped, not certified as applied or replayed. This is not a fresh database bootstrap. The historical files share timestamps and some were executed manually. The runner maintains its own private.planner_migrations ledger, independent of Supabase CLI history. Do not mix this path with db push or manual execution of new files. Editing, renaming, removing or backdating a recorded file blocks publication.

This job runs database SQL only. It does not sync project configuration, deploy Edge Functions, change templates or manage scheduled jobs. The database login has broad privileges, so review every future SQL change for its effects.
