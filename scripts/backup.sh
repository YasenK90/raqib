#!/usr/bin/env bash
# ============================================================================
# Sentinel backup — DB dump + storage-bucket mirror to off-host storage
# ----------------------------------------------------------------------------
# Run from cron on the VPS (or a compose sidecar). Requires:
#   DATABASE_URL      — Supabase Postgres connection string (pg_dump format)
#   BACKUP_DIR        — local spool directory (default /var/backups/sentinel)
#   BACKUP_S3_*       — S3-compatible off-host target (R2/B2/Wasabi all work
#                       with the aws CLI: ENDPOINT, ACCESS_KEY_ID, SECRET_ACCESS_KEY, BUCKET)
#
# An untested backup is not a backup: run scripts/restore-test.sh after the
# first backup and after every restore-target change (see DEPLOYMENT.md).
# ============================================================================
set -euo pipefail

DATABASE_URL="${DATABASE_URL:?DATABASE_URL required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sentinel}"
STAMP="$(date +%Y%m%d-%H%M%S)"
S3_TARGET="${BACKUP_S3_TARGET:-}"   # e.g. s3://my-bucket/sentinel

mkdir -p "$BACKUP_DIR"

echo "[backup] pg_dump → $BACKUP_DIR/db-$STAMP.sql.gz"
pg_dump "$DATABASE_URL" --no-owner --no-privileges | gzip > "$BACKUP_DIR/db-$STAMP.sql.gz"

for BUCKET in baselines incidents; do
    echo "[backup] storage bucket $BUCKET → $BACKUP_DIR/$BUCKET-$STAMP.tar.gz"
    docker compose exec -T storage sh -c "cd /var/lib/storage && tar czf - $BUCKET" \
        > "$BACKUP_DIR/$BUCKET-$STAMP.tar.gz" \
        || echo "[backup] WARN: bucket $BUCKET tar failed (storage container name may differ)"
done

# Mirror off-host when configured
if [ -n "$S3_TARGET" ] && command -v aws >/dev/null; then
    echo "[backup] mirroring to $S3_TARGET"
    aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 sync "$BACKUP_DIR" "$S3_TARGET" --storage-class STANDARD_IA
fi

# Prune local copies older than 14 days (off-host copies keep their own lifecycle)
find "$BACKUP_DIR" -name '*.gz' -mtime +14 -delete

echo "[backup] done: $BACKUP_DIR"
