'use strict';

// ============================================================================
// On-call rotation resolver
// ----------------------------------------------------------------------------
// Answers one question: given a workspace and an instant, WHO is on duty —
// and through which personal channels. Pure and injectable so the sweep's
// behavior is testable against fixed dates.
//
// The schedule carries a denormalized member list ([{ user_id, email,
// whatsapp_number }]) captured at save time: rotation happens at 3 AM without
// joins, and a member's channels changing is a re-save away. With no schedule,
// no members, or rotation paused (enabled = false), the resolver returns null
// and dispatch falls back to the workspace's own channels — the pre-on-call
// behavior, exactly.
// ============================================================================

const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Resolve the on-duty member.
 *
 * @param {Object} args
 * @param {{ enabled?: boolean, members?: Array<{ user_id: string, email?: string|null, whatsapp_number?: string|null }>, starts_at?: string }|null} args.schedule
 *     the oncall_schedules row, untyped from Supabase; runtime guards are the safety
 * @param {Date} [args.now]
 * @returns {{ user_id: string, email: string, whatsapp_number: string|null }|null}
 */
function resolveOnCall({ schedule, now = new Date() }) {
    if (!schedule?.enabled) return null;

    const members = Array.isArray(schedule.members) ? schedule.members : [];
    if (members.length === 0) return null;

    // Missing/invalid starts_at keeps the NaN arithmetic: no member is
    // resolvable and resolveOnCall returns null (the old runtime behavior).
    const started = schedule.starts_at ? new Date(schedule.starts_at).getTime() : NaN;
    const weeksElapsed = Math.floor(Math.max(0, now.getTime() - started) / MS_PER_WEEK);
    const onDuty = members[weeksElapsed % members.length];

    if (!onDuty?.email) return null;

    return {
        user_id: onDuty.user_id,
        email: onDuty.email,
        whatsapp_number: onDuty.whatsapp_number || null,
    };
}

/**
 * Merge on-call routing into a notification target list. When on-call is
 * active, the on-duty member's personal channels are ADDED to the dispatch —
 * the workspace channels still fire, so enabling a schedule cannot silently
 * narrow who hears about an incident.
 *
 * @param {Object} args
 * @param {Object} args.workspace — the workspace row (dispatch's own shape)
 * @param {Object|null} args.schedule
 * @param {Date} [args.now]
 * @returns {Object} the workspace shape with personal channels merged in
 */
function withOnCallRouting({ workspace, schedule, now = new Date() }) {
    const onCall = resolveOnCall({ schedule, now });
    if (!onCall) return workspace;

    return {
        ...workspace,
        on_call: {
            user_id: onCall.user_id,
            email: onCall.email,
            whatsapp_number: onCall.whatsapp_number,
        },
    };
}

module.exports = { resolveOnCall, withOnCallRouting };
