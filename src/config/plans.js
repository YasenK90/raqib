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
        currency: 'USD',
        max_domains: 200,
        min_check_interval: 30,    // 30 seconds
        whatsapp_alerts: true,
        pdf_reports: true,
        label: 'Enterprise'
    }
};

const TIER_ORDER = ['starter', 'professional', 'enterprise'];

function getPlan(tier) {
    return PLANS[tier] || null;
}

function isUpgrade(from, to) {
    return TIER_ORDER.indexOf(to) > TIER_ORDER.indexOf(from);
}

function isDowngrade(from, to) {
    return TIER_ORDER.indexOf(to) < TIER_ORDER.indexOf(from);
}

module.exports = { PLANS, getPlan, isUpgrade, isDowngrade };
