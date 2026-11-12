'use strict';

// ============================================================================
// Audit helper — one fire-and-forget writer for state changes
// ----------------------------------------------------------------------------
// The domains trigger writes DML audit rows; this helper covers the
// route/cron state changes that had no coverage (A-1): admin plan flips,
// billing transitions. Never blocks or fails the mutation — an audit write
// failure is logged, and the state change stands.
// ============================================================================

const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'audit' });

/**
 * Record one audit row. All params except `data` are ids/strings.
 *
 * @param {string} table — the logical table the change hit
 * @param {string|null} recordId — the row id (nullable for pre-auth events)
 * @param {'INSERT'|'UPDATE'|'DELETE'} operation
 * @param {Object} data — the new state (or event details for pre-auth rows)
 * @param {string|null} changedBy — acting user id
 * @param {string|null} workspaceId
 * @returns {void}
 */
function auditChange(table, recordId, operation, data, changedBy, workspaceId) {
    supabaseAdmin
        .from('audit_logs')
        .insert({
            table_name: table,
            record_id: recordId,
            operation,
            new_data: data || {},
            changed_by: changedBy,
            workspace_id: workspaceId,
        })
        .catch((err) => log.warn({ err, table, recordId }, 'Audit write failed'));
}

module.exports = { auditChange };
