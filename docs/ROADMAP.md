# Feature Roadmap — Defacement & Uptime Monitor

Planned features for the web app, grouped by theme and priority. Use this to plan sprints or decide what to build next.

---

## 1. Monitoring & Alerts

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Maintenance windows** | Allow scheduling “no alerts” periods per domain (e.g. 2–4 AM). Worker skips checks or suppresses incident creation during the window. | Reduces false alarms during deployments; better UX for agencies. | Medium (schema: `maintenance_windows` or flags on `domains`; worker logic; UI per domain). |
| **Alert preferences per domain** | Toggle WhatsApp / Email per domain; optional “quiet hours” or severity threshold (e.g. only critical). | Agencies control noise and channel per client. | Small–Medium (schema + settings UI + alert layer). |
| **Multiple alert contacts** | Support more than one WhatsApp/email per agency (e.g. team list). Store in `agencies` (JSONB) or new `agency_contacts` table. | Teams get notified; no single point of failure. | Medium (schema, UI, alert routing). |
| **Webhook outbound** | On incident create, POST to a configurable URL (per agency or per domain) with payload (domain, type, severity, timestamp). | Integrations with Slack, PagerDuty, internal tools. | Small (config field, worker calls webhook). |
| **Status page (public)** | Optional public page per agency: “All systems operational” / “Partial outage” with list of domains and last status. Subdomain or path like `status.agency.com` or `app.agency.com/status`. | Agencies can share status with end clients. | Large (new routes, optional subdomain, caching, branding). |

---

## 2. Agency & Dashboard UX

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Onboarding wizard** | After signup, guided flow: add first client → add first domain → optional billing. Single “Get started” path. | Higher activation and time-to-value. | Small (multi-step component, optional skip). |
| **White-label branding** | Agency logo, primary color, optional “Powered by” hide. Stored on `agencies`; applied in Layout and login/signup. | Better white-label for resellers. | Small (DB fields, CSS variables, logo in header). |
| **Dashboard date range** | Let user pick “Last 7 / 14 / 30 days” for the incident activity chart and stats. | Deeper insight without leaving dashboard. | Small (API params + frontend selector). |
| **Domain quick actions** | From domains list: “Pause / Resume”, “Run check now” (manual trigger). “Run check now” pushes domain to front of worker queue or triggers one-off job. | Faster reaction and testing. | Medium (API + worker trigger; rate-limit manual runs). |
| **Bulk domain import** | CSV/textarea paste: multiple URLs (and optional client). Validate and create in batch; show errors per row. | Onboarding many domains at once. | Small–Medium (API endpoint + modal or page). |

---

## 3. Billing & Usage

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Usage dashboard** | Show “X / Y domains used” and “Next billing date” or “Trial ends on” from agency + subscription. | Transparency and upgrade prompts. | Small (already have data; expose in Billing or Dashboard). |
| **Cancel / downgrade flow** | Self-serve “Cancel subscription” or “Downgrade to Starter” with Tap (or link to support). Optional retention step. | Reduces support and churn handling. | Medium (Tap API + confirmation UI). |
| **Invoice history** | List past invoices (from Tap or stored references) with link to PDF/download. | Agencies need records for accounting. | Medium (depends on Tap; may need stored invoice IDs). |

---

## 4. Admin & Operations

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Impersonate agency** | Admin can “View as” an agency: temporary view of dashboard/domains/incidents as that tenant (read-only or with banner). | Support and debugging without sharing credentials. | Medium (session/context switch, RLS or scoped client). |
| **Bulk agency actions** | Admin: extend trial, set plan_tier, set max_domains, or “Notify all” (email). | Operational scaling and trials. | Small–Medium (admin UI + API). |
| **Audit log viewer** | UI to browse `audit_logs`: filter by table, record, user, date. Export CSV. | Compliance and support. | Medium (API + filters + table/export). |
| **Health & queues** | Admin dashboard: worker last run, queue depth (if any), Redis connectivity, last error. | Ops visibility. | Small (endpoint + simple admin page). |

---

## 5. Reporting & Export

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Scheduled PDF reports** | Already have PDF report; add “Weekly on Monday 9am” (or configurable) per agency. Worker cron + optional email to agency + client emails. | Recurring client reports without manual action. | Medium (config on agency, cron job, reuse existing PDF). |
| **Incidents export** | Export filtered incidents (CSV/Excel): domain, type, severity, time, details. | Agencies need to share or analyze history. | Small (API + download link). |
| **Uptime report** | Per domain or per agency: “Uptime % last 30 days” from incident_logs + checks. Simple table or chart. | Standard SLA-style metric. | Medium (compute from logs or new aggregates). |

---

## 6. Security & Compliance

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Two-factor auth (2FA)** | Supabase supports TOTP; add “Enable 2FA” in Settings, enforce at login. | Stronger security for agency accounts. | Medium (Supabase MFA + UI). |
| **API keys** | Allow agencies to create API keys for server-to-server access (e.g. list domains, list incidents). Keys stored hashed; optional scope (read-only). | Integrations and automation. | Large (schema, generation, middleware, revocation UI). |
| **Session management** | List active sessions (device/last IP); “Revoke all other sessions”. | Security and control. | Medium (depends on how sessions are stored; Supabase may expose). |

---

## 7. Client & Multi-User (Future)

| Feature | Description | Value | Effort |
|--------|-------------|--------|--------|
| **Client portal** | Read-only view for end clients: only their domains and incidents (login via magic link or separate auth). | Agencies can give clients a branded view. | Large (new tenant type, RLS, invite flow, UI). |
| **Agency team members** | Multiple users per agency (invite by email); roles e.g. Admin / Viewer. | Teams and delegation. | Large (schema, invites, RLS, UI). |

---

## Suggested order (if picking a few next)

1. **Quick wins**: Usage dashboard on Billing, dashboard date range, incidents CSV export.  
2. **High impact**: Maintenance windows, webhook outbound, white-label branding.  
3. **Growth**: Onboarding wizard, scheduled PDF reports, cancel/downgrade flow.  
4. **Scale**: Status page, client portal or agency team members.

---

*Update this file as you implement or deprioritize items.*
