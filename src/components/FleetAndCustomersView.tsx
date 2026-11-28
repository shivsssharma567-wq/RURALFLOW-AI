import { useEffect, useState } from 'react';
import { MapPin, Plus, Sparkles, Trash2, Truck, UserCheck, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Customer, Driver, Vehicle, Village } from '../types';

export function FleetAndCustomersView({
  initialSection = 'drivers',
  canEdit = true,
}: {
  initialSection?: 'drivers' | 'vehicles' | 'customers' | 'addresses';
  canEdit?: boolean;
}) {
  const [tab, setTab] = useState<'drivers' | 'vehicles' | 'customers' | 'addresses'>(initialSection);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [villages, setVillages] = useState<Village[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Forms
  const [newDriver, setNewDriver] = useState({ name: '', phone: '', license_number: '', vehicle_id: '' });
  const [newVehicle, setNewVehicle] = useState({ name: '', registration_number: '', vehicle_type: 'Mini Truck', capacity_kg: 750, mileage_kmpl: 16, fuel_type: 'Diesel' });
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', village: '', panchayat: '', landmark: '', instructions: '' });
  const [newVillage, setNewVillage] = useState({ name: '', gram_panchayat: '', tehsil: '', district: '', landmark: '', notes: '' });
  const [rawText, setRawText] = useState('');
  const [parsedResult, setParsedResult] = useState<any>(null);

  useEffect(() => {
    setTab(initialSection);
  }, [initialSection]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [dRes, vRes, cRes, vilRes] = await Promise.all([
        apiFetch<{ drivers: Driver[] }>('/api/drivers'),
        apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
        apiFetch<{ villages: Village[] }>('/api/villages'),
      ]);
      setDrivers(dRes.drivers || []);
      setVehicles(vRes.vehicles || []);
      setCustomers(cRes.customers || []);
      setVillages(vilRes.villages || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/drivers', { method: 'POST', body: JSON.stringify(newDriver) });
    setNewDriver({ name: '', phone: '', license_number: '', vehicle_id: '' });
    loadAll();
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/vehicles', { method: 'POST', body: JSON.stringify(newVehicle) });
    setNewVehicle({ name: '', registration_number: '', vehicle_type: 'Mini Truck', capacity_kg: 750, mileage_kmpl: 16, fuel_type: 'Diesel' });
    loadAll();
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/customers', { method: 'POST', body: JSON.stringify(newCustomer) });
    setNewCustomer({ name: '', phone: '', village: '', panchayat: '', landmark: '', instructions: '' });
    loadAll();
  };

  const handleAddVillage = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/villages', { method: 'POST', body: JSON.stringify(newVillage) });
    setNewVillage({ name: '', gram_panchayat: '', tehsil: '', district: '', landmark: '', notes: '' });
    loadAll();
  };

  const handleParseAddress = async () => {
    if (!rawText.trim()) return;
    const res = await apiFetch<{ structured: any }>('/api/ai/structure-address', {
      method: 'POST',
      body: JSON.stringify({ rawAddress: rawText }),
    });
    setParsedResult(res.structured);
    setNewVillage((prev) => ({
      ...prev,
      name: res.structured.village || prev.name,
      gram_panchayat: res.structured.panchayat || prev.gram_panchayat,
      tehsil: res.structured.tehsil || prev.tehsil,
      district: res.structured.district || prev.district,
      landmark: res.structured.landmark || prev.landmark,
      notes: res.structured.instructions || prev.notes,
    }));
  };

  if (loading) {
    return <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Fleet, Customers & Rural Address Intelligence</h1>
          <p className="text-sm text-slate-500">Manage drivers, vehicle capacities, customer reliability scores, and village landmarks.</p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {[
            { id: 'drivers', label: 'Drivers' },
            { id: 'vehicles', label: 'Vehicles' },
            { id: 'customers', label: 'Customers' },
            { id: 'addresses', label: 'Rural Addresses' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}

      {tab === 'drivers' && (
        <div className="space-y-6">
          {canEdit && (
            <form onSubmit={handleAddDriver} className="bg-white rounded-xl border border-slate-200 p-5 grid sm:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name *</label>
                <input required type="text" value={newDriver.name} onChange={(e) => setNewDriver({ ...newDriver, name: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
                <input required type="tel" value={newDriver.phone} onChange={(e) => setNewDriver({ ...newDriver, phone: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">License No.</label>
                <input type="text" value={newDriver.license_number} onChange={(e) => setNewDriver({ ...newDriver, license_number: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Vehicle</label>
                <select value={newDriver.vehicle_id} onChange={(e) => setNewDriver({ ...newDriver, vehicle_id: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                  <option value="">None</option>
                  {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </div>
              <button type="submit" className="py-2 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Driver
              </button>
            </form>
          )}

          {drivers.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-600">
              Add drivers to start assigning deliveries.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {drivers.map((d) => (
                <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-emerald-800" /> {d.name}
                    </span>
                    {canEdit && (
                      <button type="button" onClick={() => apiFetch(`/api/drivers/${d.id}`, { method: 'DELETE' }).then(loadAll)} className="text-slate-400 hover:text-red-600 cursor-pointer">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 font-mono-num">{d.phone} · {d.license_number || 'License pending'}</div>
                  <div className="text-xs text-slate-500">Vehicle: {d.vehicle_name || 'Unassigned'}</div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono-num">
                    <span>{d.completed_deliveries} deliveries</span>
                    <span className="text-emerald-800 font-semibold">{d.on_time_rate}% on-time</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'vehicles' && (
        <div className="space-y-6">
          {canEdit && (
            <form onSubmit={handleAddVehicle} className="bg-white rounded-xl border border-slate-200 p-5 grid sm:grid-cols-6 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Name *</label>
                <input required type="text" placeholder="Tata Ace Gold" value={newVehicle.name} onChange={(e) => setNewVehicle({ ...newVehicle, name: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reg. Number *</label>
                <input required type="text" placeholder="UP-41-T-1234" value={newVehicle.registration_number} onChange={(e) => setNewVehicle({ ...newVehicle, registration_number: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Capacity (kg)</label>
                <input type="number" min={50} value={newVehicle.capacity_kg} onChange={(e) => setNewVehicle({ ...newVehicle, capacity_kg: Number(e.target.value) })} className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mileage (km/L)</label>
                <input type="number" step="0.5" min={4} value={newVehicle.mileage_kmpl} onChange={(e) => setNewVehicle({ ...newVehicle, mileage_kmpl: Number(e.target.value) })} className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" className="py-2 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Add Vehicle
              </button>
            </form>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {vehicles.map((v) => (
              <div key={v.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-emerald-800" /> {v.name}
                  </span>
                  {canEdit && (
                    <button type="button" onClick={() => apiFetch(`/api/vehicles/${v.id}`, { method: 'DELETE' }).then(loadAll)} className="text-slate-400 hover:text-red-600 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="text-xs font-mono-num text-slate-600">{v.registration_number} · {v.vehicle_type}</div>
                <div className="text-xs text-slate-600 font-mono-num">
                  Capacity: <strong>{v.capacity_kg} kg</strong> · {v.mileage_kmpl} km/L ({v.fuel_type})
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="capitalize font-medium text-emerald-800">{v.status}</span>
                  <span className="text-slate-500">Maint: {v.last_maintenance_date || 'Scheduled'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <div className="space-y-6">
          {canEdit && (
            <form onSubmit={handleAddCustomer} className="bg-white rounded-xl border border-slate-200 p-5 grid sm:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
                <input required type="text" value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
                <input required type="tel" value={newCustomer.phone} onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Village *</label>
                <input required type="text" value={newCustomer.village} onChange={(e) => setNewCustomer({ ...newCustomer, village: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Landmark</label>
                <input type="text" value={newCustomer.landmark} onChange={(e) => setNewCustomer({ ...newCustomer, landmark: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" className="py-2 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Save Customer
              </button>
            </form>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {customers.map((c) => (
              <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-emerald-800" /> {c.name}
                  </span>
                  <span className="font-mono-num text-xs font-bold text-emerald-800">
                    Reliability {c.reliability_score}/100
                  </span>
                </div>
                <div className="text-xs text-slate-600 font-mono-num">{c.phone}</div>
                <div className="text-xs text-slate-700">{c.landmark ? `${c.landmark}, ` : ''}{c.village}</div>
                {c.instructions && <div className="text-xs text-slate-500">Note: {c.instructions}</div>}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-mono-num">
                  <span>{c.successful_orders}/{c.total_orders} successful deliveries</span>
                  {canEdit && (
                    <button type="button" onClick={() => apiFetch(`/api/customers/${c.id}`, { method: 'DELETE' }).then(loadAll)} className="text-slate-400 hover:text-red-600 cursor-pointer">
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'addresses' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-800" /> Rural Address Structuring Assistant
            </h2>
            <p className="text-xs text-slate-500">
              Convert informal rural directions into structured Village, Gram Panchayat, Tehsil, District, and Landmark records.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="e.g. Opposite Old Banyan Chowk, Zaidpur Village, Zaidpur Gram Panchayat, Nawabganj Tehsil, Barabanki"
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleParseAddress}
                className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
              >
                Parse Rural Address
              </button>
            </div>
            {parsedResult && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                Structured fields pre-filled below. Review and save to your Village Directory.
              </div>
            )}
          </div>

          {canEdit && (
            <form onSubmit={handleAddVillage} className="bg-white rounded-xl border border-slate-200 p-5 grid sm:grid-cols-6 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Village *</label>
                <input required type="text" value={newVillage.name} onChange={(e) => setNewVillage({ ...newVillage, name: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Gram Panchayat</label>
                <input type="text" value={newVillage.gram_panchayat} onChange={(e) => setNewVillage({ ...newVillage, gram_panchayat: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tehsil</label>
                <input type="text" value={newVillage.tehsil} onChange={(e) => setNewVillage({ ...newVillage, tehsil: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
                <input type="text" value={newVillage.district} onChange={(e) => setNewVillage({ ...newVillage, district: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Key Landmark</label>
                <input type="text" value={newVillage.landmark} onChange={(e) => setNewVillage({ ...newVillage, landmark: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" className="py-2 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                Save Village
              </button>
            </form>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {villages.map((v) => (
              <div key={v.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-800" /> {v.name}
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-emerald-800">
                    Reliability {v.reliability_score}/100
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  {[v.gram_panchayat && `${v.gram_panchayat} Panchayat`, v.tehsil && `${v.tehsil} Tehsil`, v.district]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <div className="text-xs font-medium text-slate-800">Landmark: {v.landmark || 'Not specified'}</div>
                <div className="text-xs text-slate-500 font-mono-num">
                  GPS: {v.lat.toFixed(4)}, {v.lng.toFixed(4)} · Avg delay: {v.avg_delay_min} min
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
