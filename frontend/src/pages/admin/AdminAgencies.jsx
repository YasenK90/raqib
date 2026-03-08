import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { Card, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

/* ── Shared input classes ── */
const selectClass =
  "bg-surface-0 border border-border-default rounded-[var(--radius-sm)] px-2 py-1 text-xs text-text-primary outline-none transition-all duration-[var(--duration-fast)] focus:border-border-focus focus:bg-surface-1 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.15)]";

const inputClass =
  "bg-surface-0 border border-border-default rounded-[var(--radius-sm)] px-2 py-1 text-xs text-text-primary outline-none w-[70px] transition-all duration-[var(--duration-fast)] focus:border-border-focus focus:bg-surface-1 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.15)]";

function statusVariant(status) {
  const map = { active: 'success', trialing: 'warning', past_due: 'danger', canceled: 'neutral' };
  return map[status] || 'neutral';
}

export const AdminAgencies = () => {
  const { isAdmin } = useAuth();
  const [agencies, setAgencies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [editData, setEditData] = useState({});
  const [saving, setSaving] = useState(false);

  const fetchAgencies = async () => {
    try {
      setLoading(true);
      const data = await api.admin.agencies.list();
      setAgencies(data.agencies || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAgencies(); }, []);

  const startEditing = (agency) => {
    setEditingId(agency.id);
    setEditData({
      plan_tier: agency.plan_tier,
      max_domains: agency.max_domains,
      subscription_status: agency.subscription_status,
    });
  };

  const handleSave = async (id) => {
    setSaving(true);
    try {
      await api.admin.agencies.update(id, editData);
      setEditingId(null);
      fetchAgencies();
    } catch (err) {
      alert('Failed to update agency: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <Card>
        <CardBody className="text-center py-8">
          <p className="text-danger font-bold">Access Denied</p>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* ── Page header ── */}
      <div>
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">All Agencies</h1>
          <Badge variant="brand">ADMIN</Badge>
        </div>
        <p className="text-text-secondary text-sm mt-1">Manage all registered agencies on the platform.</p>
      </div>

      {/* ── Table ── */}
      <Card className="overflow-hidden">
        {loading ? (
          <CardBody className="py-12 text-center">
            <p className="text-text-secondary">Loading agencies...</p>
          </CardBody>
        ) : agencies.length === 0 ? (
          <CardBody className="py-12 flex flex-col items-center text-center">
            <h3 className="font-display text-base font-semibold mb-1">No agencies registered</h3>
            <p className="text-text-tertiary text-[0.8125rem]">No agencies have signed up yet.</p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['Agency', 'Email', 'Plan', 'Domains', 'Status', 'Registered', ''].map(h => (
                    <th key={h} className={`text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0 ${h === '' ? 'text-right' : ''}`}>
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {agencies.map(agency => (
                  <tr key={agency.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-surface-2/50">
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] font-medium">{agency.name}</td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary">{agency.email}</td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      {editingId === agency.id ? (
                        <select
                          className={selectClass}
                          value={editData.plan_tier}
                          onChange={e => setEditData({ ...editData, plan_tier: e.target.value })}
                        >
                          <option value="starter">Starter</option>
                          <option value="professional">Professional</option>
                          <option value="enterprise">Enterprise</option>
                        </select>
                      ) : (
                        <Badge variant="neutral">{agency.plan_tier}</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      {editingId === agency.id ? (
                        <input
                          type="number"
                          className={inputClass}
                          value={editData.max_domains}
                          onChange={e => setEditData({ ...editData, max_domains: parseInt(e.target.value) })}
                          min={1}
                        />
                      ) : (
                        <span>{agency.domain_count} / {agency.max_domains}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      {editingId === agency.id ? (
                        <select
                          className={selectClass}
                          value={editData.subscription_status}
                          onChange={e => setEditData({ ...editData, subscription_status: e.target.value })}
                        >
                          <option value="trialing">Trialing</option>
                          <option value="active">Active</option>
                          <option value="past_due">Past Due</option>
                          <option value="canceled">Canceled</option>
                        </select>
                      ) : (
                        <Badge variant={statusVariant(agency.subscription_status)}>
                          {agency.subscription_status}
                        </Badge>
                      )}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary whitespace-nowrap">
                      {new Date(agency.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-right">
                      {editingId === agency.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <Button size="sm" onClick={() => handleSave(agency.id)} loading={saving}>
                            Save
                          </Button>
                          <Button variant="secondary" size="sm" onClick={() => setEditingId(null)}>
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => startEditing(agency)}>
                          Edit
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
