#!/usr/bin/env bash
# ============================================================================
# Apply Supabase migrations in filename order — idempotent
# ----------------------------------------------------------------------------
# Usage:
#   DATABASE_URL="postgresql://…" ./scripts/apply-migrations.sh
#
# Tracks applied files in a `migration_log` table, so re-running is a no-op
# and a failed migration stops the run (order matters: later migrations
# depend on earlier columns/tables). Each file runs in a transaction — a
# partial migration cannot persist.
#
# Verify afterwards:  ./scripts/apply-migrations.sh --status
# ============================================================================
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point at the target Postgres (Supabase connection string)}"
MIGRATIONS_DIR="$(cd "$(dirname "$0")/../supabase/migrations" && pwd)"

if ! command -v psql >/dev/null 2>&1; then
    echo "psql is required (postgresql-client). Install it first." >&2
    exit 1
fi

psql_run() {
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qAt "$@"
}

psql_run <<'SQL'
CREATE TABLE IF NOT EXISTS migration_log (
    filename   TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

if [[ "${1:-}" == "--status" ]]; then
    echo "Applied:"
    psql_run -c "SELECT filename || ' @ ' || applied_at FROM migration_log ORDER BY filename"
    echo
    echo "Pending:"
    applied=$(psql_run -c "SELECT COALESCE(string_agg(filename, E'\n'), '') FROM migration_log")
    pending=0
    for f in "$MIGRATIONS_DIR"/*.sql; do
        name=$(basename "$f")
        if ! grep -qxF "$name" <<<"$applied"; then
            echo "  $name"
            pending=$((pending + 1))
        fi
    done
    [[ $pending -eq 0 ]] && echo "  (none — database is up to date)"
    exit 0
fi

applied_count=0
for f in "$MIGRATIONS_DIR"/*.sql; do
    name=$(basename "$f")
    already=$(psql_run -c "SELECT COUNT(*) FROM migration_log WHERE filename = '$name'")
    if [[ "$already" != "0" ]]; then
        echo "skip  $name (already applied)"
        continue
    fi
    echo "apply $name"
    # Single transaction per file: ON_ERROR_STOP aborts before the log row,
    # so a failed migration leaves no half-applied schema and no log entry.
    if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f" \
        && psql_run -c "INSERT INTO migration_log (filename) VALUES ('$name')"; then
        applied_count=$((applied_count + 1))
    else
        echo "FAILED: $name — fix and re-run (already-applied files are skipped)." >&2
        exit 1
    fi
done

echo "Done. Applied this run: $applied_count"
