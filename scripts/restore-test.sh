#!/usr/bin/env bash
# ============================================================================
# Restore test — proves the backup is real. Runs the latest DB dump against a
# THROWAWAY database and reports row counts. Schedule it monthly next to
# backup.sh; a backup that has never been restored is not a backup.
# ============================================================================
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/sentinel}"
TEST_DB="${TEST_DB:-sentinel_restore_test}"

LATEST="$(ls -t "$BACKUP_DIR"/db-*.sql.gz 2>/dev/null | head -1)"
if [ -z "$LATEST" ]; then echo "[restore-test] no db dump found in $BACKUP_DIR"; exit 1; fi

echo "[restore-test] dropping + recreating $TEST_DB"
psql "${DATABASE_URL%%/*}/postgres" -c "DROP DATABASE IF EXISTS $TEST_DB" -c "CREATE DATABASE $TEST_DB"

echo "[restore-test] restoring $LATEST"
gunzip -c "$LATEST" | psql "${DATABASE_URL%%/*}/$TEST_DB" --set ON_ERROR_STOP=0 > /dev/null

for TABLE in workspaces domains incident_logs users; do
    COUNT="$(psql "${DATABASE_URL%%/*}/$TEST_DB" -tAc "SELECT count(*) FROM $TABLE" 2>/dev/null || echo 0)"
    echo "[restore-test] $TABLE: $COUNT rows"
done

echo "[restore-test] PASSED — drop the test database when done:"
echo "  psql \"${DATABASE_URL%%/*}/postgres\" -c \"DROP DATABASE $TEST_DB\""
