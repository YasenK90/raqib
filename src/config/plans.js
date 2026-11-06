'use strict';

const PLANS = {
    starter: {
        tier: 'starter',
        price: 0,
        currency: 'USD',
        max_domains: 10,
        min_check_interval: 300,   // 5 minutes
        whatsapp_alerts: false,
        pdf_reports: false,
        label: 'Starter'
    },
    professional: {
        tier: 'professional',
        price: 49,
        annual_price: 490,
        currency: 'USD',
        max_domains: 50,
        min_check_interval: 60,    // 1 minute
        whatsapp_alerts: true,
        pdf_reports: true,
        label: 'Professional'
    },
    enterprise: {
        tier: 'enterprise',
        price: 149,
        annual_price: 1490,
        currency: 'USD',
        max_domains: 200,
        min_check_interval: 30,    // 30 seconds
        whatsapp_alerts: true,
        pdf_reports: true,
        label: 'Enterprise'
    }
};

const TIER_ORDER = ['starter', 'professional', 'enterprise'];

/** @typedef {Object} Plan
 * @property {string} tier
 * @property {number} price
 * @property {number} [annual_price]
 * @property {string} currency
 * @property {number} max_domains
 * @property {number} min_check_interval
 * @property {boolean} whatsapp_alerts
 * @property {boolean} pdf_reports
 * @property {string} label
 */

/**
 * @param {string} tier
 * @returns {Plan|null}
 */
function getPlan(tier) {
    return (/** @type {Record<string, Plan>} */ (PLANS))[tier] || null;
}

const BILLING_CYCLES = ['monthly', 'annual'];
const CYCLE_DAYS = { monthly: 30, annual: 365 };

/**
 * The charge amount for a plan on a billing cycle. Starter is always free.
 * @param {string} tier
 * @param {string} cycle — 'monthly' | 'annual'
 * @returns {number}
 */
function cyclePrice(tier, cycle) {
    const plan = (/** @type {Record<string, Plan>} */ (PLANS))[tier];
    if (!plan) return 0;
    if (cycle === 'annual') return plan.annual_price ?? plan.price * 12;
    return plan.price;
}

/**
 * @param {string} from @param {string} to
 * @returns {boolean}
 */
function isUpgrade(from, to) {
    return TIER_ORDER.indexOf(to) > TIER_ORDER.indexOf(from);
}

/**
 * @param {string} from @param {string} to
 * @returns {boolean}
 */
function isDowngrade(from, to) {
    return TIER_ORDER.indexOf(to) < TIER_ORDER.indexOf(from);
}

module.exports = { PLANS, getPlan, isUpgrade, isDowngrade, cyclePrice, BILLING_CYCLES, CYCLE_DAYS };
