'use strict';

const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { queueFor } = require('./queue');
const { logger, createCycleLogger } = require('../config/logger');
const { startHeartbeat, recordCycle } = require('./heartbeat');

const MONITOR_CRON = process.env.MONITOR_CRON || '*/5 * * * *';
const SCHEDULER_BATCH = parseInt(process.env.SCHEDULER_BATCH, 10) || 500;
// Regions that run checks. One job per (domain, region): with a single region
// the behavior is identical to before; adding CHECK_REGIONS=primary,fra later
// doubles the jobs and the confirmation policy (processor.js) starts
// correlating observations across regions. No migration — deployment config.
const REGIONS = (process.env.CHECK_REGIONS || 'primary')
    .split(',')
    .map(r => r.trim().toLowerCase())
    .filter(Boolean);

/**
 * Enqueue domain-check jobs for all active domains that are due.
 * Runs on a cron schedule — the actual checking is done by the BullMQ worker.
 */
async function enqueueDueChecks() {
    const log = createCycleLogger();
    log.info('Scheduling cycle started');

    try {
        // Bounded per cycle: a fleet beyond SCHEDULER_BATCH waits one cycle
        // (five minutes) instead of the query growing without limit. Oldest-
        // checked-first ordering means the tail is exactly who is next due.
        const { data: domains, error } = await supabaseAdmin
            .from('domains')
            .select('id, url, workspace_id, last_checked_at, consecutive_failures, check_interval, stack_baseline, workspace:workspaces!inner(subscription_status)')
            .eq('is_active', true)
            .in('workspace.subscription_status', ['trialing', 'active'])
            .order('last_checked_at', { ascending: true, nullsFirst: true })
            .limit(SCHEDULER_BATCH);

        if (error) {
            log.error({ err: error }, 'Failed to fetch domains');
            await recordCycle({ ok: false });
            return;
        }

        if (!domains || domains.length === 0) {
            log.info('No active domains to check');
            await recordCycle({ total: 0, due: 0, enqueued: 0 });
            return;
        }

        const now = Date.now();
        const dueDomains = domains.filter(d => {
            if (!d.last_checked_at) return true;
            const elapsed = now - new Date(d.last_checked_at).getTime();
            return elapsed >= (d.check_interval || 300) * 1000;
        });

        log.info({ total: domains.length, due: dueDomains.length }, 'Domains evaluated');

        if (dueDomains.length === 0) {
            await recordCycle({ total: domains.length, due: 0, enqueued: 0 });
            return;
        }

        // One job per (domain, region). The jobId includes the region so two
        // regions' jobs for the same domain coexist in the cycle.
        const jobs = dueDomains.flatMap(d => REGIONS.map(region => ({
            name: 'check',
            data: {
                domainId: d.id,
                url: d.url,
                workspaceId: d.workspace_id,
                region,
                // Baselines are read fresh at check time — a queued job must
                // compare against the reference as it is when it RUNS.
                consecutiveFailures: d.consecutive_failures || 0,
                stackBaseline: d.stack_baseline || null,
                cycleId: log.bindings().cycleId
            },
            opts: {
                jobId: `${d.id}-${region}-${now}`,
                priority: d.consecutive_failures > 0 ? 1 : 5   // Prioritise previously-failing domains
            }
        })));

        // One region's jobs go to that region's queue: a job labeled `fra`
        // must be executed by the fra worker, or the region label lies about
        // the vantage point. Single-region: all jobs share the legacy queue.
        const byRegion = new Map();
        for (const job of jobs) {
            if (!byRegion.has(job.data.region)) byRegion.set(job.data.region, []);
            byRegion.get(job.data.region).push(job);
        }
        for (const [region, regionJobs] of byRegion) {
            await queueFor(region).addBulk(regionJobs);
        }
        log.info({ enqueued: jobs.length, regions: REGIONS }, 'Jobs enqueued');
        await recordCycle({ total: domains.length, due: dueDomains.length, enqueued: jobs.length });
    } catch (err) {
        log.error({ err }, 'Scheduling cycle failed');
        await recordCycle({ ok: false });
    }
}

function startScheduler() {
    logger.info({ cron: MONITOR_CRON }, 'Starting domain-check scheduler');

    // Liveness first: if the very first cycle throws, /health should still be
    // able to say the process came up rather than reporting nothing at all.
    startHeartbeat();

    // Run once immediately on startup
    enqueueDueChecks();

    cron.schedule(MONITOR_CRON, enqueueDueChecks, {
        timezone: 'Asia/Dubai'
    });
}

module.exports = { startScheduler, enqueueDueChecks };
