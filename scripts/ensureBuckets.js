'use strict';

// ============================================================================
// Provision the screenshot storage buckets
// ----------------------------------------------------------------------------
// Idempotent. Run once per environment, before the worker takes its first
// screenshot:
//
//   node scripts/ensureBuckets.js       (or: npm run setup:storage)
//
// This replaces the manual "create two buckets in the dashboard" step that
// docs/DEPLOYMENT.md used to carry. That step was skippable without producing a
// single error — which is exactly what happened: the code uploaded to a bucket
// named `screenshots` that nothing ever created, and every upload failed into a
// bare `catch {}`.
//
// Exit codes: 0 when both buckets exist, 1 when either could not be created, so
// this can gate a deploy.
// ============================================================================

require('dotenv').config();

const { ensureBuckets, BUCKETS } = require('../src/storage/screenshots');
const { logger } = require('../src/config/logger');

const log = logger.child({ component: 'ensure-buckets' });

async function main() {
    for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
        if (!process.env[key]) {
            log.error({ missing: key }, 'Missing required environment variable');
            process.exit(1);
        }
    }

    log.info({ buckets: Object.values(BUCKETS) }, 'Ensuring storage buckets');

    const result = await ensureBuckets();

    if (result.created.length > 0) log.info({ created: result.created }, 'Buckets created');
    if (result.existing.length > 0) log.info({ existing: result.existing }, 'Buckets already present');

    if (!result.ok) {
        log.error({ errors: result.errors }, 'Bucket provisioning failed — screenshots will not persist');
        process.exit(1);
    }

    log.info('Storage buckets ready');
    process.exit(0);
}

main().catch((err) => {
    log.error({ err }, 'Bucket provisioning threw');
    process.exit(1);
});
