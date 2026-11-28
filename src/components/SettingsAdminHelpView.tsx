import { useEffect, useState } from 'react';
import { Bell, Database, HelpCircle, Lock, ShieldAlert, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { Business, BusinessSettings, NotificationItem, PricingPlan, User } from '../types';

export function NotificationsView() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    load();
  };

  if (loading) return <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-500">Order, route, delay, and driver synchronization updates (SMS/WhatsApp hooks ready).</p>
        </div>
        {items.some((i) => !i.is_read) && (
          <button type="button" onClick={markAllRead} className="px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
            Mark All Read
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No notifications yet.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {items.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${!n.is_read ? 'bg-emerald-50/40' : ''}`}>
              <div className="flex items-start gap-3">
                <Bell className={`w-4 h-4 mt-1 shrink-0 ${n.severity === 'warning' ? 'text-amber-600' : 'text-emerald-800'}`} />
                <div>
                  <div className="text-sm font-semibold text-slate-900">{n.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                  <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                    {new Date(n.created_at).toLocaleString()} · Channel: {n.channel}
                  </div>
                </div>
              </div>
              {!n.is_read && (
                <button
                  type="button"
                  onClick={() => apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' }).then(load)}
                  className="text-xs font-medium text-emerald-800 hover:underline shrink-0 cursor-pointer"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsView({ user, onAccountDeleted }: { user: User; onAccountDeleted: () => void }) {
  const [business, setBusiness] = useState<Business | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [invite, setInvite] = useState({ fullName: '', email: '', mobile: '', role: 'dispatcher', password: '' });
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const load = async () => {
    const [bRes, tRes] = await Promise.all([
      apiFetch<{ business: Business; settings: BusinessSettings }>('/api/business'),
      user.role === 'owner' || user.role === 'dispatcher'
        ? apiFetch<{ members: any[] }>('/api/team').catch(() => ({ members: [] }))
        : Promise.resolve({ members: [] }),
    ]);
    setBusiness(bRes.business);
    setSettings(bRes.settings);
    setMembers(tRes.members || []);
  };

  useEffect(() => {
    load();
  }, []);

  const saveBusinessAndCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await Promise.all([
        apiFetch('/api/business', { method: 'PUT', body: JSON.stringify(business) }),
        apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
      ]);
      setStatusMsg('Business profile and cost parameters saved.');
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiFetch('/api/team/invite', { method: 'POST', body: JSON.stringify(invite) });
      setInvite({ fullName: '', email: '', mobile: '', role: 'dispatcher', password: '' });
      setStatusMsg('Team member added.');
      load();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiFetch('/api/auth/delete-account', {
        method: 'POST',
        body: JSON.stringify({ confirmText: deleteConfirm }),
      });
      setAuthToken(null);
      onAccountDeleted();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  if (!business || !settings) return <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />;

  const canEditSettings = user.role === 'owner' || user.role === 'dispatcher';

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Business & Cost Settings</h1>
        <p className="text-sm text-slate-500">Configure fuel pricing, mileage, driver rates, team roles, and data privacy.</p>
      </div>

      {statusMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{statusMsg}</div>}
      {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{errorMsg}</div>}

      <form onSubmit={saveBusinessAndCost} className="bg-white rounded-xl border border-slate-200 p-6 space-y-6">
        <div>
          <h2 className="text-base font-bold text-slate-900 mb-3">Business Profile & Hub Coordinates</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
              <input disabled={!canEditSettings} type="text" value={business.name} onChange={(e) => setBusiness({ ...business, name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Operating Location</label>
              <input disabled={!canEditSettings} type="text" value={business.location} onChange={(e) => setBusiness({ ...business, location: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
              <input disabled={!canEditSettings} type="text" value={business.gstin} onChange={(e) => setBusiness({ ...business, gstin: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hub Lat</label>
                <input disabled={!canEditSettings} type="number" step="0.0001" value={business.depot_lat} onChange={(e) => setBusiness({ ...business, depot_lat: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hub Lng</label>
                <input disabled={!canEditSettings} type="number" step="0.0001" value={business.depot_lng} onChange={(e) => setBusiness({ ...business, depot_lng: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200">
          <h2 className="text-base font-bold text-slate-900 mb-3">Cost Optimization Parameters</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fuel Price (₹ / Liter)</label>
              <input disabled={!canEditSettings} type="number" step="0.5" value={settings.fuel_price_per_liter} onChange={(e) => setSettings({ ...settings, fuel_price_per_liter: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default Mileage (km/L)</label>
              <input disabled={!canEditSettings} type="number" step="0.5" value={settings.default_mileage_kmpl} onChange={(e) => setSettings({ ...settings, default_mileage_kmpl: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Driver Cost / Trip (₹)</label>
              <input disabled={!canEditSettings} type="number" value={settings.driver_cost_per_trip} onChange={(e) => setSettings({ ...settings, driver_cost_per_trip: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Avg Rural Speed (km/h)</label>
              <input disabled={!canEditSettings} type="number" value={settings.avg_rural_speed_kmph} onChange={(e) => setSettings({ ...settings, avg_rural_speed_kmph: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stop Dwell Time (min)</label>
              <input disabled={!canEditSettings} type="number" value={settings.stop_dwell_min} onChange={(e) => setSettings({ ...settings, stop_dwell_min: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
            </div>
          </div>
        </div>

        {canEditSettings && (
          <button type="submit" className="px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer">
            Save Configuration
          </button>
        )}
      </form>

      {/* Role-Based Team Management */}
      {user.role === 'owner' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-800" /> Team & Role-Based Access
          </h2>
          <form onSubmit={handleInvite} className="grid sm:grid-cols-5 gap-2.5 items-end">
            <input required placeholder="Full Name" value={invite.fullName} onChange={(e) => setInvite({ ...invite, fullName: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <input required type="email" placeholder="Email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <input required placeholder="Mobile" value={invite.mobile} onChange={(e) => setInvite({ ...invite, mobile: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
              <option value="dispatcher">Dispatcher / Manager</option>
              <option value="driver">Driver</option>
              <option value="staff">Staff</option>
              <option value="owner">Co-Owner / Admin</option>
            </select>
            <input required minLength={8} type="password" placeholder="Temp Password (8+)" value={invite.password} onChange={(e) => setInvite({ ...invite, password: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <button type="submit" className="sm:col-span-5 py-2 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer w-fit">
              Add Team Member
            </button>
          </form>

          <div className="divide-y divide-slate-100 text-xs pt-2">
            {members.map((m) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-semibold text-slate-900">{m.full_name}</span>
                  <span className="text-slate-500 ml-2">{m.email} · {m.mobile}</span>
                </div>
                <span className="capitalize font-semibold text-emerald-800">{m.role}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sample Dataset Management */}
      {canEditSettings && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-800" /> Sample Rural Dataset Controls
            </h2>
            <p className="text-xs text-slate-500 mt-1">Load or cleanly remove clearly labeled [Sample] records without touching your real orders.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => apiFetch('/api/sample-data/load', { method: 'POST' }).then(() => setStatusMsg('Sample dataset loaded.'))}
              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Load Sample Data
            </button>
            <button
              type="button"
              onClick={() => apiFetch('/api/sample-data', { method: 'DELETE' }).then(() => setStatusMsg('All [Sample] records removed.'))}
              className="px-3.5 py-2 text-xs font-semibold text-red-700 border border-red-200 bg-red-50 rounded-lg cursor-pointer"
            >
              Remove Sample Data
            </button>
          </div>
        </div>
      )}

      {/* Account & Data Deletion */}
      <div className="bg-white rounded-xl border border-red-200 p-6 space-y-3">
        <h2 className="text-base font-bold text-red-800 flex items-center gap-2">
          <Trash2 className="w-4 h-4" /> Data & Account Deletion
        </h2>
        <p className="text-xs text-slate-600">
          Permanently delete your user account and all business, order, route, and customer records you own. This action cannot be undone.
        </p>
        <form onSubmit={handleDeleteAccount} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Type DELETE to confirm"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            disabled={deleteConfirm !== 'DELETE'}
            className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
          >
            Permanently Delete Account
          </button>
        </form>
      </div>
    </div>
  );
}

export function HelpSupportView() {
  const [requests, setRequests] = useState<any[]>([]);
  const [form, setForm] = useState({ category: 'Orders', subject: '', message: '' });
  const [sent, setSent] = useState(false);

  const load = () => apiFetch<{ requests: any[] }>('/api/support').then((r) => setRequests(r.requests || []));
  useEffect(() => { load(); }, []);

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/support', { method: 'POST', body: JSON.stringify(form) });
    setForm({ category: 'Orders', subject: '', message: '' });
    setSent(true);
    load();
  };

  const faqs = [
    { cat: 'Getting Started', q: 'How do I add villages that have no street numbers?', a: 'Use the Landmark and Gram Panchayat fields when creating orders, or paste informal notes into the AI Rural Address Structuring box.' },
    { cat: 'AI Optimization', q: 'How does Smart Order Grouping reduce delivery costs?', a: 'It clusters orders within nearby village radii while respecting vehicle weight limits so one consolidated trip replaces multiple individual trips.' },
    { cat: 'Offline Mode', q: 'What works when a driver loses mobile internet?', a: 'Assigned routes, customer phones, landmarks, and instructions remain cached on the device. Status updates and proof queue locally and sync automatically once signal returns.' },
    { cat: 'Vehicles & Drivers', q: 'Will RuralFlow overload a vehicle?', a: 'No. Route generation verifies total order weight against your vehicle capacity and blocks overloaded assignments.' },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <HelpCircle className="w-6 h-6 text-emerald-800" /> Help & Support Center
        </h1>
        <p className="text-sm text-slate-500">Guides for orders, route optimization, offline driver sync, and account support.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {faqs.map((f) => (
          <div key={f.q} className="bg-white rounded-xl border border-slate-200 p-5">
            <div className="text-xs font-semibold text-emerald-800">{f.cat}</div>
            <h3 className="text-sm font-bold text-slate-900 mt-1">{f.q}</h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">{f.a}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900">Contact Support / Report a Problem</h2>
        {sent && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">Support ticket submitted.</div>}
        <form onSubmit={submitTicket} className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
              <option>Getting Started</option>
              <option>Orders</option>
              <option>Routes</option>
              <option>Drivers</option>
              <option>Vehicles</option>
              <option>AI Optimization</option>
              <option>Offline Mode</option>
              <option>Billing</option>
              <option>Account</option>
            </select>
            <input required placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          </div>
          <textarea required rows={3} placeholder="Describe the issue or request..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          <button type="submit" className="px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer">
            Submit Request
          </button>
        </form>

        {requests.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <div className="text-xs font-semibold text-slate-700">Your Recent Requests</div>
            {requests.map((r) => (
              <div key={r.id} className="text-xs flex items-center justify-between py-1.5 border-b border-slate-100">
                <span><strong>[{r.category}]</strong> {r.subject}</span>
                <span className="capitalize font-medium text-emerald-800">{r.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PlatformAdminView() {
  const [status, setStatus] = useState<{ isPlatformAdmin: boolean; adminClaimed: boolean; requiresEnvPasscode: boolean } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [overview, setOverview] = useState<any>(null);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    const st = await apiFetch('/api/platform-admin/status');
    setStatus(st);
    if (st.isPlatformAdmin) {
      const ov = await apiFetch('/api/platform-admin/overview');
      setOverview(ov);
      setPlans(ov.pricingPlans || []);
    }
  };

  useEffect(() => { load(); }, []);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/platform-admin/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSavePricing = async () => {
    await apiFetch('/api/platform-admin/pricing', {
      method: 'PUT',
      body: JSON.stringify({ plans }),
    });
    load();
  };

  if (!status) return <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />;

  if (!status.isPlatformAdmin) {
    return (
      <div className="max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-900 font-bold">
          <Lock className="w-5 h-5 text-emerald-800" /> Protected Platform Admin Console
        </div>
        {status.adminClaimed && !status.requiresEnvPasscode ? (
          <p className="text-xs text-slate-600">
            Platform administrator access is restricted and already assigned. Contact your system owner.
          </p>
        ) : (
          <form onSubmit={handleClaim} className="space-y-3">
            <p className="text-xs text-slate-600">
              {status.requiresEnvPasscode
                ? 'Enter the configured ADMIN_PASSCODE to unlock platform governance.'
                : 'No platform administrator has been claimed yet. Claim first-run platform admin access for this account.'}
            </p>
            {status.requiresEnvPasscode && (
              <input
                type="password"
                placeholder="Admin passcode"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            )}
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
              Unlock Admin Console
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-emerald-800" /> Platform Admin Dashboard
        </h1>
        <p className="text-sm text-slate-500">Manage tenant businesses, SaaS plans, support tickets, and system health.</p>
      </div>

      {overview && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Registered Businesses</div>
              <div className="text-2xl font-bold font-mono-num mt-1">{overview.businesses.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Total Users</div>
              <div className="text-2xl font-bold font-mono-num mt-1">{overview.users.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Database</div>
              <div className="text-sm font-bold text-emerald-700 mt-2 uppercase">{overview.systemHealth.databaseStatus}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Gemini AI Key</div>
              <div className="text-sm font-bold mt-2">{overview.systemHealth.geminiConfigured ? 'Configured' : 'Missing Secret'}</div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Businesses & Subscriptions</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {overview.businesses.map((b: any) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">{b.name} ({b.location})</div>
                    <div className="text-slate-500">{b.owner_name} · {b.owner_email} · {b.orders_count} orders · {b.routes_count} routes</div>
                  </div>
                  <select
                    value={b.plan}
                    onChange={(e) => apiFetch(`/api/platform-admin/business/${b.id}/plan`, { method: 'PATCH', body: JSON.stringify({ plan: e.target.value }) }).then(load)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white capitalize"
                  >
                    <option value="free">Free</option>
                    <option value="growth">Growth</option>
                    <option value="business">Business</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Configurable Landing Page Pricing (INR/mo)</h2>
              <button type="button" onClick={handleSavePricing} className="px-4 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Save Pricing
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              {plans.map((p, idx) => (
                <div key={p.id} className="p-4 rounded-lg border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-900">{p.name}</div>
                  <input
                    type="number"
                    value={p.monthlyPriceInr}
                    onChange={(e) => {
                      const next = [...plans];
                      next[idx] = { ...p, monthlyPriceInr: Number(e.target.value) };
                      setPlans(next);
                    }}
                    className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Support Requests</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {overview.supportRequests.map((s: any) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold">{s.category}: {s.subject}</div>
                    <div className="text-slate-600">{s.message}</div>
                  </div>
                  <select
                    value={s.status}
                    onChange={(e) => apiFetch(`/api/platform-admin/support/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) }).then(load)}
                    className="px-2 py-1 border border-slate-300 rounded bg-white"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
