import { useState } from 'react';
import { ArrowRight, CheckCircle2, Database, MapPin, Package, Route, Truck, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Business } from '../types';

interface OnboardingWizardProps {
  business: Business;
  onComplete: () => void;
}

export function OnboardingWizard({ business, onComplete }: OnboardingWizardProps) {
  const [step, setStep] = useState<number>(Math.max(1, Math.min(7, business.onboarding_step || 1)));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Step 1-3 business fields
  const [bizForm, setBizForm] = useState({
    name: business.name,
    business_type: business.business_type,
    location: business.location,
    district: business.district || '',
    state: business.state || '',
    depot_lat: business.depot_lat || 26.9255,
    depot_lng: business.depot_lng || 81.1965,
  });

  // Step 4 vehicle
  const [vehicle, setVehicle] = useState({
    name: 'Tata Ace Mini Truck',
    registration_number: '',
    vehicle_type: 'Mini Truck',
    capacity_kg: 750,
    mileage_kmpl: 18,
  });
  const [createdVehicleId, setCreatedVehicleId] = useState<string | null>(null);

  // Step 5 driver
  const [driver, setDriver] = useState({
    name: '',
    phone: '',
    license_number: '',
  });
  const [createdDriverId, setCreatedDriverId] = useState<string | null>(null);

  // Step 6 order
  const [order, setOrder] = useState({
    customer_name: '',
    phone: '',
    village: '',
    panchayat: '',
    landmark: '',
    package_type: 'Agricultural Supplies',
    weight_kg: 45,
    deadline: '16:30',
  });
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(null);
  const [routeResult, setRouteResult] = useState<any>(null);

  const saveStepProgress = async (nextStep: number, completed = false) => {
    await apiFetch('/api/business/onboarding', {
      method: 'PUT',
      body: JSON.stringify({
        step: nextStep,
        completed,
        ...bizForm,
      }),
    });
  };

  const handleNextFromInfo = async () => {
    setError('');
    setLoading(true);
    try {
      const next = step + 1;
      await saveStepProgress(next);
      setStep(next);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ vehicle: { id: string } }>('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify(vehicle),
      });
      setCreatedVehicleId(res.vehicle.id);
      await saveStepProgress(5);
      setStep(5);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ driver: { id: string } }>('/api/drivers', {
        method: 'POST',
        body: JSON.stringify({ ...driver, vehicle_id: createdVehicleId }),
      });
      setCreatedDriverId(res.driver.id);
      await saveStepProgress(6);
      setStep(6);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAddOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ order: { id: string } }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify(order),
      });
      setCreatedOrderId(res.order.id);
      await saveStepProgress(7);
      setStep(7);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateFirstRoute = async () => {
    setError('');
    setLoading(true);
    try {
      if (createdOrderId) {
        const res = await apiFetch('/api/optimize/route', {
          method: 'POST',
          body: JSON.stringify({
            orderIds: [createdOrderId],
            vehicleId: createdVehicleId,
            driverId: createdDriverId,
            goal: 'balanced',
            routeName: 'First Delivery Route',
          }),
        });
        setRouteResult(res.route);
      }
      await saveStepProgress(7, true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSampleAndEnter = async () => {
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/sample-data/load', { method: 'POST' });
      await saveStepProgress(7, true);
      onComplete();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSkipToDashboard = async () => {
    setLoading(true);
    try {
      await saveStepProgress(7, true);
      onComplete();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6 flex items-center justify-center">
      <div className="max-w-2xl w-full bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold text-emerald-800 font-mono-num">Step {step} of 7</p>
            <h1 className="text-xl font-bold text-slate-900 mt-0.5">Set up {bizForm.name}</h1>
          </div>
          <button
            type="button"
            onClick={handleSkipToDashboard}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Skip to Dashboard
          </button>
        </div>

        {/* Progress bar */}
        <div className="mt-4 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-700 transition-all duration-300"
            style={{ width: `${(step / 7) * 100}%` }}
          />
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="mt-6">
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">Business Information</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
                <input
                  type="text"
                  value={bizForm.name}
                  onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={handleNextFromInfo}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Continue <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">Business Type</h2>
              <p className="text-xs text-slate-500">Helps configure default package handling and rural delivery timing.</p>
              <select
                value={bizForm.business_type}
                onChange={(e) => setBizForm({ ...bizForm, business_type: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option>Agricultural & Produce Aggregator</option>
                <option>Dairy & Milk Collection</option>
                <option>Grocery & Kirana Distributor</option>
                <option>FMCG & Beverage Wholesale</option>
                <option>Rural Pharmacy & Healthcare Supply</option>
                <option>Local Retail & E-Commerce</option>
                <option>Rural Delivery / Courier Service</option>
              </select>
              <button
                type="button"
                onClick={handleNextFromInfo}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Continue <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-emerald-800" />
                <h2 className="text-lg font-semibold text-slate-900">Operating Location & Dispatch Hub</h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Town / Hub Location</label>
                  <input
                    type="text"
                    value={bizForm.location}
                    onChange={(e) => setBizForm({ ...bizForm, location: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
                  <input
                    type="text"
                    placeholder="e.g. Barabanki"
                    value={bizForm.district}
                    onChange={(e) => setBizForm({ ...bizForm, district: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Hub Latitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={bizForm.depot_lat}
                    onChange={(e) => setBizForm({ ...bizForm, depot_lat: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Hub Longitude</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={bizForm.depot_lng}
                    onChange={(e) => setBizForm({ ...bizForm, depot_lng: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleNextFromInfo}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Save Hub Location <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 4 && (
            <form onSubmit={handleAddVehicle} className="space-y-4">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-emerald-800" />
                <h2 className="text-lg font-semibold text-slate-900">Add Your First Vehicle</h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Name *</label>
                  <input
                    required
                    type="text"
                    value={vehicle.name}
                    onChange={(e) => setVehicle({ ...vehicle, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Registration Number *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. UP-41-T-1234"
                    value={vehicle.registration_number}
                    onChange={(e) => setVehicle({ ...vehicle, registration_number: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Capacity (kg)</label>
                  <input
                    required
                    type="number"
                    min={50}
                    value={vehicle.capacity_kg}
                    onChange={(e) => setVehicle({ ...vehicle, capacity_kg: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mileage (km/L)</label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    min={4}
                    value={vehicle.mileage_kmpl}
                    onChange={(e) => setVehicle({ ...vehicle, mileage_kmpl: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Save Vehicle & Continue <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleLoadSampleAndEnter}
                  className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Database className="w-4 h-4" /> Load Labeled Sample Dataset Instead
                </button>
              </div>
            </form>
          )}

          {step === 5 && (
            <form onSubmit={handleAddDriver} className="space-y-4">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-800" />
                <h2 className="text-lg font-semibold text-slate-900">Add Your First Driver</h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Driver Full Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Rajesh Kumar"
                    value={driver.name}
                    onChange={(e) => setDriver({ ...driver, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    required
                    type="tel"
                    placeholder="+91 98..."
                    value={driver.phone}
                    onChange={(e) => setDriver({ ...driver, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Save Driver & Continue <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {step === 6 && (
            <form onSubmit={handleAddOrder} className="space-y-4">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-emerald-800" />
                <h2 className="text-lg font-semibold text-slate-900">Add Your First Delivery Order</h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer / Shop Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Kisan Beej Bhandar"
                    value={order.customer_name}
                    onChange={(e) => setOrder({ ...order, customer_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number *</label>
                  <input
                    required
                    type="tel"
                    value={order.phone}
                    onChange={(e) => setOrder({ ...order, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Village *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Rampur"
                    value={order.village}
                    onChange={(e) => setOrder({ ...order, village: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Landmark (Rural Address)</label>
                  <input
                    type="text"
                    placeholder="e.g. Near Government Primary School"
                    value={order.landmark}
                    onChange={(e) => setOrder({ ...order, landmark: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Weight (kg)</label>
                  <input
                    type="number"
                    min={1}
                    value={order.weight_kg}
                    onChange={(e) => setOrder({ ...order, weight_kg: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Deadline</label>
                  <input
                    type="time"
                    value={order.deadline}
                    onChange={(e) => setOrder({ ...order, deadline: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Save Order & Continue <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {step === 7 && (
            <div className="space-y-5">
              {!routeResult ? (
                <>
                  <div className="flex items-center gap-2">
                    <Route className="w-5 h-5 text-emerald-800" />
                    <h2 className="text-lg font-semibold text-slate-900">Generate Your First Optimized Route</h2>
                  </div>
                  <p className="text-sm text-slate-600">
                    Run RuralFlow AI route planning on your first order to calculate distance, ETA, and estimated delivery cost.
                  </p>
                  <button
                    type="button"
                    onClick={handleGenerateFirstRoute}
                    disabled={loading}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    {loading ? 'Optimizing...' : 'Generate Optimized Route'}
                  </button>
                </>
              ) : (
                <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-900 font-bold text-base">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                    Your first optimized delivery plan is ready.
                  </div>
                  <div className="grid grid-cols-3 gap-4 text-sm pt-2">
                    <div>
                      <div className="text-xs text-slate-500">Route</div>
                      <div className="font-semibold font-mono-num">{routeResult.route_code}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Distance</div>
                      <div className="font-semibold font-mono-num">{routeResult.total_distance_km} km</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Estimated Cost</div>
                      <div className="font-semibold font-mono-num">₹{routeResult.estimated_cost_inr}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onComplete}
                    className="mt-3 inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    Open Operations Dashboard <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
