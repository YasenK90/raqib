'use strict';

// Local Supabase stack seed script.
// Run AFTER `npx supabase start`. Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.
// Idempotent: deletes existing seed users by email before recreating.

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
    process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
});

const PASSWORD = 'password123';

// ── Seed accounts ────────────────────────────────────────────────────────────
const USERS = [
    { email: 'apimaster90@gmail.com', workspaceName: 'Sentinel HQ',     isAdmin: true  },
    { email: 'owner@acme.test',       workspaceName: 'Acme Web Studio',  isAdmin: false },
    { email: 'owner@nova.test',       workspaceName: 'Nova Digital',     isAdmin: false },
    { email: 'member@acme.test',      workspaceName: null,               isAdmin: false }, // extra member
];

// ── Helpers ──────────────────────────────────────────────────────────────────
function daysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString();
}
function daysFromNow(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString();
}
function hoursAgo(h) {
    return new Date(Date.now() - h * 3600_000).toISOString();
}
// Invitations store only the SHA-256 of the token (migration 09) — the raw
// token exists in the invite URL, never at rest.
function tok() { return crypto.randomBytes(24).toString('hex'); }
function tokHash() { return crypto.createHash('sha256').update(tok(), 'utf8').digest('hex'); }

async function createUser(email, workspaceName) {
    const { data, error } = await admin.auth.admin.createUser({
        email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: workspaceName ? { full_name: workspaceName } : {},
    });
    if (error) throw new Error(`createUser(${email}): ${error.message}`);
    return data.user;
}

async function getWorkspace(userId) {
    const { data, error } = await admin
        .from('memberships')
        .select('workspace_id, workspaces(*)')
        .eq('user_id', userId)
        .eq('role', 'owner')
        .single();
    if (error) throw new Error(`getWorkspace(${userId}): ${error.message}`);
    return data.workspaces;
}

async function deleteUserByEmail(email) {
    const { data } = await admin.auth.admin.listUsers();
    const existing = data?.users?.find(u => u.email === email);
    if (existing) {
        await admin.auth.admin.deleteUser(existing.id);
        console.log(`  deleted existing user: ${email}`);
    }
    // Deleting the auth user does NOT cascade to its auto-provisioned workspace
    // (workspaces.auth_user_id has no FK to auth.users). The workspace's UNIQUE
    // (email) would then collide when the trigger re-provisions on the next run,
    // surfacing as "Database error creating new user". Purge it by email here so
    // re-seeding stays idempotent; this cascades to memberships/groups/domains/
    // incidents/invoices/invitations.
    await admin.from('workspaces').delete().eq('email', email);
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function seed() {
    console.log('\n🌱  Seeding local Supabase stack…\n');

    // 1. Clean up existing seed users (idempotent)
    console.log('── Cleaning up existing seed users…');
    for (const u of USERS) await deleteUserByEmail(u.email);

    // 2. Create owner accounts (trigger auto-provisions workspace + membership)
    console.log('\n── Creating accounts…');
    const owners = {};
    for (const u of USERS.filter(u => u.workspaceName)) {
        const user = await createUser(u.email, u.workspaceName);
        owners[u.email] = user;
        console.log(`  ✓ ${u.email}  (${u.workspaceName})`);
    }

    // 3. Fetch auto-provisioned workspaces
    const wsHQ   = await getWorkspace(owners['apimaster90@gmail.com'].id);
    const wsAcme = await getWorkspace(owners['owner@acme.test'].id);
    const wsNova = await getWorkspace(owners['owner@nova.test'].id);

    // 4. Update workspace billing state for variety
    await admin.from('workspaces').update({
        plan_tier: 'professional', subscription_status: 'active',
        max_domains: 50,
        current_period_start: daysAgo(15), current_period_end: daysFromNow(15),
    }).eq('id', wsAcme.id);

    await admin.from('workspaces').update({
        plan_tier: 'enterprise', subscription_status: 'past_due',
        max_domains: 200,
        current_period_start: daysAgo(35), current_period_end: daysAgo(5),
    }).eq('id', wsNova.id);

    // wsHQ stays trialing/starter (default from trigger)

    // 5. Extra member for Acme (exercises Team page)
    const memberUser = await createUser('member@acme.test', null);
    await admin.from('memberships').insert({
        workspace_id: wsAcme.id, user_id: memberUser.id, role: 'member',
    });
    console.log('  ✓ member@acme.test  (member of Acme Web Studio)');

    // 5b. Locales — one workspace and one user on Arabic so both resolution
    //     paths are observable in dev without hand-editing rows. Profiles are
    //     created by the handle_new_user trigger, so these are UPDATEs.
    console.log('\n── Setting locales…');
    await admin.from('workspaces').update({ locale: 'ar' }).eq('id', wsNova.id);
    await admin.from('profiles').update({ locale: 'ar' }).eq('user_id', owners['owner@nova.test'].id);
    console.log('  ✓ Nova Digital workspace + owner@nova.test on ar');

    // 6. Groups
    console.log('\n── Inserting groups…');
    const { data: groups } = await admin.from('groups').insert([
        // HQ groups
        { workspace_id: wsHQ.id,   name: 'Gulf Retail Group',   contact_email: 'it@gulfretail.ae',   contact_phone: '+971501234567', notes: 'Priority account — 24h SLA' },
        { workspace_id: wsHQ.id,   name: 'Riyadh Finance Co',   contact_email: 'web@rfc.sa',          contact_phone: '+966112345678', notes: 'Quarterly PDF reports required' },
        // Acme groups
        { workspace_id: wsAcme.id, name: 'Bloom Ecommerce',     contact_email: 'ops@bloom.io',        contact_phone: '+12025550101',  notes: 'High-traffic store' },
        { workspace_id: wsAcme.id, name: 'Vertex SaaS',         contact_email: 'devops@vertex.dev',   contact_phone: '+12025550102',  notes: 'Staging + prod both monitored' },
        { workspace_id: wsAcme.id, name: 'Maple Media',         contact_email: 'admin@maplemedia.ca', contact_phone: '+14165550103',  notes: '' },
        // Nova groups
        { workspace_id: wsNova.id, name: 'Dune Hospitality',    contact_email: 'tech@dunehotels.com', contact_phone: '+97142345678',  notes: 'SSL expiry alerts critical' },
        { workspace_id: wsNova.id, name: 'Crescent Logistics',  contact_email: 'it@crescent.ae',      contact_phone: '+97143456789',  notes: '' },
    ]).select();
    console.log(`  ✓ ${groups.length} groups`);

    const [gGulf, gRFC, gBloom, gVertex, gMaple, gDune, gCrescent] = groups;

    // 7. Domains (18 total, all statuses covered, incl. 2 ungrouped)
    console.log('\n── Inserting domains…');
    const domainRows = [
        // HQ / Gulf Retail
        { workspace_id: wsHQ.id,   group_id: gGulf.id,     url: 'https://gulfretail.ae',          last_status: 'healthy',     last_checked_at: hoursAgo(0.1), check_interval: 60,  ssl_expiry_at: daysFromNow(180), baseline_hash: 'phash_abc001', baseline_set_at: daysAgo(30) },
        { workspace_id: wsHQ.id,   group_id: gGulf.id,     url: 'https://shop.gulfretail.ae',     last_status: 'down',        last_checked_at: hoursAgo(0.5), check_interval: 60,  consecutive_failures: 4 },
        { workspace_id: wsHQ.id,   group_id: gRFC.id,      url: 'https://rfc.sa',                 last_status: 'ssl_warning', last_checked_at: hoursAgo(1),   check_interval: 300, ssl_expiry_at: daysFromNow(10) },
        { workspace_id: wsHQ.id,   group_id: gRFC.id,      url: 'https://portal.rfc.sa',          last_status: 'healthy',     last_checked_at: hoursAgo(0.2), check_interval: 300, ssl_expiry_at: daysFromNow(90), baseline_hash: 'phash_abc002', baseline_set_at: daysAgo(14) },
        // Acme / Bloom
        { workspace_id: wsAcme.id, group_id: gBloom.id,    url: 'https://bloom.io',               last_status: 'healthy',     last_checked_at: hoursAgo(0.1), check_interval: 60,  ssl_expiry_at: daysFromNow(200), baseline_hash: 'phash_acm001', baseline_set_at: daysAgo(7) },
        { workspace_id: wsAcme.id, group_id: gBloom.id,    url: 'https://api.bloom.io',           last_status: 'defaced',     last_checked_at: hoursAgo(2),   check_interval: 60,  consecutive_failures: 1, baseline_hash: 'phash_acm002', baseline_set_at: daysAgo(7) },
        { workspace_id: wsAcme.id, group_id: gBloom.id,    url: 'https://staging.bloom.io',       last_status: 'pending',     check_interval: 300 },
        // Acme / Vertex
        { workspace_id: wsAcme.id, group_id: gVertex.id,   url: 'https://vertex.dev',             last_status: 'healthy',     last_checked_at: hoursAgo(0.3), check_interval: 120, ssl_expiry_at: daysFromNow(60), baseline_hash: 'phash_acm003', baseline_set_at: daysAgo(21) },
        { workspace_id: wsAcme.id, group_id: gVertex.id,   url: 'https://app.vertex.dev',         last_status: 'down',        last_checked_at: hoursAgo(1),   check_interval: 120, consecutive_failures: 7 },
        // Acme / Maple
        { workspace_id: wsAcme.id, group_id: gMaple.id,    url: 'https://maplemedia.ca',          last_status: 'healthy',     last_checked_at: hoursAgo(0.5), check_interval: 300, ssl_expiry_at: daysFromNow(120) },
        // Nova / Dune
        { workspace_id: wsNova.id, group_id: gDune.id,     url: 'https://dunehotels.com',         last_status: 'healthy',     last_checked_at: hoursAgo(0.2), check_interval: 60,  ssl_expiry_at: daysFromNow(8),  baseline_hash: 'phash_nov001', baseline_set_at: daysAgo(5) },
        { workspace_id: wsNova.id, group_id: gDune.id,     url: 'https://book.dunehotels.com',    last_status: 'ssl_warning', last_checked_at: hoursAgo(0.5), check_interval: 60,  ssl_expiry_at: daysFromNow(6) },
        { workspace_id: wsNova.id, group_id: gDune.id,     url: 'https://admin.dunehotels.com',   last_status: 'defaced',     last_checked_at: hoursAgo(3),   check_interval: 300, consecutive_failures: 2, baseline_hash: 'phash_nov002', baseline_set_at: daysAgo(10) },
        // Nova / Crescent
        { workspace_id: wsNova.id, group_id: gCrescent.id, url: 'https://crescent.ae',            last_status: 'healthy',     last_checked_at: hoursAgo(0.1), check_interval: 300, ssl_expiry_at: daysFromNow(150) },
        { workspace_id: wsNova.id, group_id: gCrescent.id, url: 'https://track.crescent.ae',      last_status: 'down',        last_checked_at: hoursAgo(4),   check_interval: 300, consecutive_failures: 12 },
        { workspace_id: wsNova.id, group_id: gCrescent.id, url: 'https://portal.crescent.ae',     last_status: 'pending',     check_interval: 300 },
        // Ungrouped — in-house / solo use case, no group assigned
        { workspace_id: wsHQ.id,   group_id: null,         url: 'https://status.gulfretail.ae',   last_status: 'healthy',     last_checked_at: hoursAgo(0.3), check_interval: 300, ssl_expiry_at: daysFromNow(150) },
        { workspace_id: wsAcme.id, group_id: null,         url: 'https://acmewebstudio.com',      last_status: 'healthy',     last_checked_at: hoursAgo(0.4), check_interval: 300, ssl_expiry_at: daysFromNow(75) },
    ];
    // PostgREST bulk insert uses the UNION of keys across all rows and writes an
    // explicit NULL for any row missing a key — which bypasses the column DEFAULT
    // and trips `consecutive_failures` NOT NULL. Normalize it on every row.
    for (const r of domainRows) if (r.consecutive_failures == null) r.consecutive_failures = 0;
    const { data: domains, error: domErr } = await admin.from('domains').insert(domainRows).select();
    if (domErr) throw new Error(`domains insert: ${domErr.message}${domErr.details ? ' | ' + domErr.details : ''}${domErr.hint ? ' | ' + domErr.hint : ''}`);
    console.log(`  ✓ ${domains.length} domains`);

    // Map url → domain row for incident FK
    const byUrl = Object.fromEntries(domains.map(d => [d.url, d]));

    // 8. Incidents — spread across types/severities/days for chart curve
    console.log('\n── Inserting incidents…');
    const incidents = [];
    const incidentDefs = [
        // HQ
        { url: 'https://shop.gulfretail.ae',      type: 'downtime',    severity: 'critical', daysAgoN: 0,  resolved: false, details: { status_code: 503, message: 'Service Unavailable' } },
        { url: 'https://shop.gulfretail.ae',      type: 'downtime',    severity: 'high',     daysAgoN: 3,  resolved: true,  details: { status_code: 502, duration_minutes: 18 } },
        { url: 'https://rfc.sa',                  type: 'ssl_warning', severity: 'medium',   daysAgoN: 1,  resolved: false, details: { ssl_days_remaining: 10, domain: 'rfc.sa' } },
        { url: 'https://rfc.sa',                  type: 'ssl_expiry',  severity: 'high',     daysAgoN: 8,  resolved: true,  details: { expired_at: daysAgo(8) } },
        // Acme
        { url: 'https://api.bloom.io',            type: 'defacement',  severity: 'critical', daysAgoN: 0,  resolved: false, details: { diff_percent: 73.4, changed_elements: 12 } },
        { url: 'https://api.bloom.io',            type: 'downtime',    severity: 'medium',   daysAgoN: 5,  resolved: true,  details: { status_code: 500, duration_minutes: 7 } },
        { url: 'https://app.vertex.dev',          type: 'downtime',    severity: 'high',     daysAgoN: 0,  resolved: false, details: { status_code: 0,   message: 'Connection refused' } },
        { url: 'https://app.vertex.dev',          type: 'downtime',    severity: 'low',      daysAgoN: 2,  resolved: true,  details: { status_code: 504, duration_minutes: 3 } },
        { url: 'https://app.vertex.dev',          type: 'downtime',    severity: 'medium',   daysAgoN: 6,  resolved: true,  details: { status_code: 503, duration_minutes: 22 } },
        { url: 'https://bloom.io',                type: 'ssl_warning', severity: 'low',      daysAgoN: 4,  resolved: true,  details: { ssl_days_remaining: 14 } },
        // Nova
        { url: 'https://admin.dunehotels.com',    type: 'defacement',  severity: 'critical', daysAgoN: 0,  resolved: false, details: { diff_percent: 91.2, changed_elements: 28 } },
        { url: 'https://admin.dunehotels.com',    type: 'defacement',  severity: 'high',     daysAgoN: 7,  resolved: true,  details: { diff_percent: 55.1, changed_elements: 9 } },
        { url: 'https://book.dunehotels.com',     type: 'ssl_warning', severity: 'high',     daysAgoN: 1,  resolved: false, details: { ssl_days_remaining: 6 } },
        { url: 'https://track.crescent.ae',       type: 'downtime',    severity: 'critical', daysAgoN: 0,  resolved: false, details: { status_code: 0,   message: 'DNS resolution failed' } },
        { url: 'https://track.crescent.ae',       type: 'downtime',    severity: 'medium',   daysAgoN: 4,  resolved: true,  details: { status_code: 503, duration_minutes: 45 } },
        { url: 'https://dunehotels.com',          type: 'ssl_warning', severity: 'medium',   daysAgoN: 2,  resolved: true,  details: { ssl_days_remaining: 12 } },
    ];

    for (const def of incidentDefs) {
        const domain = byUrl[def.url];
        if (!domain) continue;
        const createdAt = new Date(Date.now() - def.daysAgoN * 86_400_000 - Math.random() * 3_600_000).toISOString();
        incidents.push({
            domain_id:    domain.id,
            workspace_id: domain.workspace_id,
            type:         def.type,
            severity:     def.severity,
            details:      def.details,
            resolved_at:  def.resolved ? new Date(new Date(createdAt).getTime() + (def.details.duration_minutes || 60) * 60_000).toISOString() : null,
            created_at:   createdAt,
        });
    }
    await admin.from('incident_logs').insert(incidents);
    console.log(`  ✓ ${incidents.length} incidents`);

    // 9. Invoices (for Acme + Nova — the paid/active workspaces)
    console.log('\n── Inserting invoices…');
    await admin.from('invoices').insert([
        { workspace_id: wsAcme.id, tap_charge_id: 'ch_acme_001', amount: 49.00, currency: 'USD', status: 'paid',   plan_tier: 'professional', description: 'Professional plan — monthly', period_start: daysAgo(45), period_end: daysAgo(15), paid_at: daysAgo(45) },
        { workspace_id: wsAcme.id, tap_charge_id: 'ch_acme_002', amount: 49.00, currency: 'USD', status: 'paid',   plan_tier: 'professional', description: 'Professional plan — monthly', period_start: daysAgo(15), period_end: daysFromNow(15), paid_at: daysAgo(15) },
        { workspace_id: wsNova.id, tap_charge_id: 'ch_nova_001', amount: 149.00, currency: 'USD', status: 'paid',  plan_tier: 'enterprise',    description: 'Enterprise plan — monthly',     period_start: daysAgo(65), period_end: daysAgo(35), paid_at: daysAgo(65) },
        { workspace_id: wsNova.id, tap_charge_id: 'ch_nova_002', amount: 149.00, currency: 'USD', status: 'failed', plan_tier: 'enterprise',   description: 'Enterprise plan — monthly',     period_start: daysAgo(35), period_end: daysAgo(5),  paid_at: null },
    ]);
    console.log('  ✓ 4 invoices');

    // 10. Invitations (one pending per workspace)
    console.log('\n── Inserting invitations…');
    await admin.from('invitations').insert([
        { workspace_id: wsHQ.id,   email: 'analyst@sentinel.test',  role: 'member', token_hash: tokHash(), invited_by: owners['apimaster90@gmail.com'].id, expires_at: daysFromNow(7) },
        { workspace_id: wsAcme.id, email: 'designer@acme.test',     role: 'member', token_hash: tokHash(), invited_by: owners['owner@acme.test'].id,       expires_at: daysFromNow(7) },
        { workspace_id: wsNova.id, email: 'contractor@nova.test',   role: 'admin',  token_hash: tokHash(), invited_by: owners['owner@nova.test'].id,        expires_at: daysFromNow(3) },
    ]);
    console.log('  ✓ 3 invitations');

    console.log('\n✅  Seed complete!\n');
    console.log('┌─────────────────────────────────────────────────────────────┐');
    console.log('│  SEEDED ACCOUNTS  (password: password123)                   │');
    console.log('├─────────────────────────────────────────────────────────────┤');
    console.log('│  apimaster90@gmail.com  — admin + owner of Sentinel HQ      │');
    console.log('│  owner@acme.test        — owner of Acme Web Studio           │');
    console.log('│  owner@nova.test        — owner of Nova Digital              │');
    console.log('│  member@acme.test       — member of Acme Web Studio          │');
    console.log('└─────────────────────────────────────────────────────────────┘\n');
}

seed().catch(err => {
    console.error('\n❌  Seed failed:', err.message);
    process.exit(1);
});
