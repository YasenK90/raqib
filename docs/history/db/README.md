# Historical schema — DO NOT APPLY

These files describe the schema **before** the workspace/groups rename and are kept
only so the migration history is readable. Applying any of them produces a database
the running code cannot work against.

Concretely, `schema.sql` and `migrations/002`–`006` predate migration
`00000000000003_workspace_pivot.sql` in the canonical set. They still use `clients`
where the product now uses `groups`, they carry `agency_id` columns that were
dropped, and they have no `profiles` table — so signup, RLS and every
workspace-scoped read fail in different ways depending on which file you ran.

**The canonical schema is [`supabase/migrations/`](../../../supabase/migrations/)**,
applied in filename order. See [`docs/DEPLOYMENT.md`](../../DEPLOYMENT.md) Step 2.

They were moved here from the repository root because a directory named `db/`
containing a file named `schema.sql` reads like the place to start, and a single
`psql -f db/schema.sql` was enough to produce a broken database with no error to
suggest why.
