import { useEffect, useState } from 'react';
import { Download, Edit3, Plus, Search, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, downloadCsvContent } from '../lib/api';
import type { Order } from '../types';

export function OrdersView({ canEdit = true }: { canEdit?: boolean }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'weight' | 'priority'>('newest');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [rawRuralText, setRawRuralText] = useState('');
  const [structuring, setStructuring] = useState(false);

  const [form, setForm] = useState({
    customer_name: '',
    phone: '',
    pickup_location: 'Main Dispatch Hub',
    village: '',
    panchayat: '',
    tehsil: '',
    district: '',
    landmark: '',
    nearby_location: '',
    instructions: '',
    package_type: 'Agricultural Supplies',
    weight_kg: 25,
    quantity: 1,
    priority: 'normal' as 'normal' | 'high' | 'urgent',
    deadline: '16:30',
    preferred_time: 'Afternoon',
    payment_status: 'pending' as 'pending' | 'paid' | 'cod',
    status: 'pending' as Order['status'],
    lat: '',
    lng: '',
  });

  const loadOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ orders: Order[] }>(`/api/orders?${qs.toString()}`);
      setOrders(res.orders || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [statusFilter]);

  const openAddModal = () => {
    setEditingOrder(null);
    setRawRuralText('');
    setForm({
      customer_name: '',
      phone: '',
      pickup_location: 'Main Dispatch Hub',
      village: '',
      panchayat: '',
      tehsil: '',
      district: '',
      landmark: '',
      nearby_location: '',
      instructions: '',
      package_type: 'Agricultural Supplies',
      weight_kg: 25,
      quantity: 1,
      priority: 'normal',
      deadline: '16:30',
      preferred_time: 'Afternoon',
      payment_status: 'pending',
      status: 'pending',
      lat: '',
      lng: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (o: Order) => {
    setEditingOrder(o);
    setForm({
      customer_name: o.customer_name,
      phone: o.phone,
      pickup_location: o.pickup_location,
      village: o.village,
      panchayat: o.panchayat,
      tehsil: o.tehsil,
      district: o.district,
      landmark: o.landmark,
      nearby_location: o.nearby_location,
      instructions: o.instructions,
      package_type: o.package_type,
      weight_kg: o.weight_kg,
      quantity: o.quantity,
      priority: o.priority,
      deadline: o.deadline,
      preferred_time: o.preferred_time,
      payment_status: o.payment_status,
      status: o.status,
      lat: String(o.lat),
      lng: String(o.lng),
    });
    setModalOpen(true);
  };

  const handleStructureAddress = async () => {
    if (!rawRuralText.trim()) return;
    setStructuring(true);
    try {
      const res = await apiFetch<{ structured: any }>('/api/ai/structure-address', {
        method: 'POST',
        body: JSON.stringify({ rawAddress: rawRuralText }),
      });
      const s = res.structured;
      setForm((prev) => ({
        ...prev,
        village: s.village || prev.village,
        panchayat: s.panchayat || prev.panchayat,
        tehsil: s.tehsil || prev.tehsil,
        district: s.district || prev.district,
        landmark: s.landmark || prev.landmark,
        nearby_location: s.nearbyLocation || prev.nearby_location,
        instructions: s.instructions || prev.instructions,
      }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setStructuring(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingOrder) {
        await apiFetch(`/api/orders/${editingOrder.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/orders', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await loadOrders();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/orders/${id}`, { method: 'DELETE' });
      await loadOrders();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportCsv = async () => {
    const csv = await apiFetch<string>('/api/orders/export');
    downloadCsvContent('ruralflow-orders.csv', csv);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;

    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
    const rows = lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] || '';
      });
      return {
        customer_name: obj.customername || obj.customer || obj.name || '',
        phone: obj.phone || obj.mobile || '',
        village: obj.village || '',
        panchayat: obj.panchayat || obj.grampanchayat || '',
        tehsil: obj.tehsil || '',
        district: obj.district || '',
        landmark: obj.landmark || '',
        package_type: obj.packagetype || obj.package || 'General Goods',
        weight_kg: Number(obj.weightkg || obj.weight || 15),
        quantity: Number(obj.quantity || 1),
        priority: obj.priority || 'normal',
        deadline: obj.deadline || '17:00',
      };
    });

    await apiFetch('/api/orders/bulk', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    e.target.value = '';
    await loadOrders();
  };

  const sortedOrders = [...orders].sort((a, b) => {
    if (sortBy === 'weight') return b.weight_kg - a.weight_kg;
    if (sortBy === 'priority') {
      const rank = { urgent: 3, high: 2, normal: 1 };
      return (rank[b.priority] || 1) - (rank[a.priority] || 1);
    }
    return 0;
  });

  const tabs = [
    { id: 'all', label: 'All Orders' },
    { id: 'pending', label: 'Pending' },
    { id: 'in_transit', label: 'In Transit' },
    { id: 'delivered', label: 'Delivered' },
    { id: 'delayed', label: 'Delayed' },
    { id: 'failed_returned', label: 'Failed / Returned' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Order Management</h1>
          <p className="text-sm text-slate-500">Manage village deliveries, deadlines, weights, and rural landmarks.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canEdit && (
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Bulk CSV Import
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Order
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
      )}

      {/* Filters & Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadOrders();
            }}
            className="relative flex-1 sm:w-64"
          >
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, customer, village..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </form>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="newest">Sort: Newest</option>
            <option value="priority">Sort: Priority</option>
            <option value="weight">Sort: Weight</option>
          </select>
        </div>
      </div>

      {/* Table / Mobile Cards */}
      {loading ? (
        <div className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />
      ) : sortedOrders.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <p className="text-base font-semibold text-slate-900">No orders match this view.</p>
          <p className="text-sm text-slate-500 mt-1">Add a new order or switch filters.</p>
          {canEdit && (
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Add Your First Order
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 bg-slate-50">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Customer & Phone</th>
                  <th className="py-3 px-4">Village & Landmark</th>
                  <th className="py-3 px-4 text-right">Weight</th>
                  <th className="py-3 px-4">Priority / Deadline</th>
                  <th className="py-3 px-4">Status</th>
                  {canEdit && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                      {o.order_code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{o.customer_name}</div>
                      <div className="text-xs text-slate-500 font-mono-num">{o.phone}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{o.village}{o.panchayat ? ` · ${o.panchayat}` : ''}</div>
                      <div className="text-xs text-slate-500 truncate max-w-xs">{o.landmark || o.delivery_location}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {o.weight_kg} kg
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <span className="capitalize font-medium">{o.priority}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono-num">{o.deadline || '17:00'}</span>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold capitalize">
                      <span className={o.status === 'delivered' ? 'text-emerald-700' : o.status === 'delayed' || o.status === 'failed' ? 'text-red-700' : 'text-slate-700'}>
                        {o.status.replace('_', ' ')}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button type="button" onClick={() => openEditModal(o)} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer" title="Edit">
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => handleDelete(o.id)} className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer" title="Delete">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {sortedOrders.map((o) => (
              <div key={o.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-num text-sm font-bold text-slate-900">{o.order_code}</span>
                  <span className="text-xs font-semibold capitalize text-emerald-800">{o.status.replace('_', ' ')}</span>
                </div>
                <div className="text-sm font-medium text-slate-900">{o.customer_name} · {o.phone}</div>
                <div className="text-xs text-slate-600">{o.village} — {o.landmark || o.delivery_location}</div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span className="font-mono-num">{o.weight_kg} kg · {o.priority} · {o.deadline}</span>
                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => openEditModal(o)} className="text-slate-700 font-medium">Edit</button>
                      <button type="button" onClick={() => handleDelete(o.id)} className="text-red-600 font-medium">Delete</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Add / Edit Order Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">{editingOrder ? `Edit ${editingOrder.order_code}` : 'Add Delivery Order'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* AI Rural Address Structurer */}
            {!editingOrder && (
              <div className="mb-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Paste unstructured rural address (AI Rural Address Structuring)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={rawRuralText}
                    onChange={(e) => setRawRuralText(e.target.value)}
                    placeholder="e.g. Near Government Primary School, Rampur Village, Rampur Kalan Panchayat, Barabanki"
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleStructureAddress}
                    disabled={structuring}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {structuring ? 'Parsing...' : 'Structure Fields'}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
                  <input required type="text" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number *</label>
                  <input required type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Village *</label>
                  <input required type="text" value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Gram Panchayat</label>
                  <input type="text" value={form.panchayat} onChange={(e) => setForm({ ...form, panchayat: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tehsil / Block</label>
                  <input type="text" value={form.tehsil} onChange={(e) => setForm({ ...form, tehsil: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
                  <input type="text" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Landmark (School, Mandir, Bridge, Chowk)</label>
                  <input type="text" value={form.landmark} onChange={(e) => setForm({ ...form, landmark: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Package Type</label>
                  <input type="text" value={form.package_type} onChange={(e) => setForm({ ...form, package_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Weight (kg)</label>
                    <input type="number" min={0.5} step="0.5" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
                    <input type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as any })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Deadline</label>
                  <input type="time" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Status</label>
                  <select value={form.payment_status} onChange={(e) => setForm({ ...form, payment_status: e.target.value as any })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                    <option value="cod">Cash on Delivery (COD)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Order Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    <option value="pending">Pending</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="assigned">Assigned</option>
                    <option value="in_transit">In Transit</option>
                    <option value="delivered">Delivered</option>
                    <option value="delayed">Delayed</option>
                    <option value="failed">Failed</option>
                    <option value="returned">Returned</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Driver Delivery Instructions</label>
                  <input type="text" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer">
                  {editingOrder ? 'Save Changes' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
