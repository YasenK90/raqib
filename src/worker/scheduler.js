'use strict';

const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { domainCheckQueue } = require('./queue');
const { logger, createCycleLogger } = require('../config/logger');

const MONITOR_CRON = process.env.MONITOR_CRON || '*/5 * * * *';

/**
 * Enqueue domain-check jobs for all active domains that are due.
 * Runs on a cron schedule — the actual checking is done by the BullMQ worker.
 */
async function enqueueDueChecks() {
    const log = createCycleLogger();
    log.info('Scheduling cycle started');

    try {
        const { data: domains, error } = await supabaseAdmin
            .from('domains')
            .select('id, url, workspace_id, baseline_hash, last_checked_at, consecutive_failures, check_interval, workspace:workspaces!inner(subscription_status)')
            .eq('is_active', true)
            .in('workspace.subscription_status', ['trialing', 'active'])
            .order('last_checked_at', { ascending: true, nullsFirst: true });

        if (error) {
            log.error({ err: error }, 'Failed to fetch domains');
            return;
        }

        if (!domains || domains.length === 0) {
            log.info('No active domains to check');
            return;
        }

        const now = Date.now();
        const dueDomains = domains.filter(d => {
            if (!d.last_checked_at) return true;
            const elapsed = now - new Date(d.last_checked_at).getTime();
            return elapsed >= (d.check_interval || 300) * 1000;
        });

        log.info({ total: domains.length, due: dueDomains.length }, 'Domains evaluated');

        if (dueDomains.length === 0) return;

        const jobs = dueDomains.map(d => ({
            name: 'check',
            data: {
                domainId: d.id,
                url: d.url,
                workspaceId: d.workspace_id,
                baselineHash: d.baseline_hash,
                consecutiveFailures: d.consecutive_failures || 0,
                cycleId: log.bindings().cycleId
            },
            opts: {
                jobId: `${d.id}-${now}`,
                priority: d.consecutive_failures > 0 ? 1 : 5   // Prioritise previously-failing domains
            }
        }));

        await domainCheckQueue.addBulk(jobs);
        log.info({ enqueued: jobs.length }, 'Jobs enqueued');
    } catch (err) {
        log.error({ err }, 'Scheduling cycle failed');
    }
}

function startScheduler() {
    logger.info({ cron: MONITOR_CRON }, 'Starting domain-check scheduler');

    // Run once immediately on startup
    enqueueDueChecks();

    cron.schedule(MONITOR_CRON, enqueueDueChecks, {
        scheduled: true,
        timezone: 'Asia/Dubai'
    });
}

module.exports = { startScheduler, enqueueDueChecks };
