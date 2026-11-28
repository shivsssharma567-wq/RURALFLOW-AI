import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  Layers,
  Loader2,
  PackageCheck,
  Route,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { LeafletMap, type MapMarkerPoint } from './LeafletMap';
import type { Business, Driver, Order, Vehicle } from '../types';

export function OptimizationView({ onRouteCreated }: { onRouteCreated?: () => void }) {
  const [subTab, setSubTab] = useState<'grouping' | 'planner' | 'whatif'>('grouping');
  const [orders, setOrders] = useState<Order[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Clustering result
  const [clusterData, setClusterData] = useState<any>(null);
  const [clusteringBusy, setClusteringBusy] = useState(false);

  // Route planner state
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [goal, setGoal] = useState<'cheapest' | 'fastest' | 'balanced' | 'min_distance'>('balanced');
  const [progressStage, setProgressStage] = useState('');
  const [lastCreatedResult, setLastCreatedResult] = useState<any>(null);

  // What-If state
  const [whatIfVehicleA, setWhatIfVehicleA] = useState('');
  const [whatIfVehicleB, setWhatIfVehicleB] = useState('');
  const [whatIfResult, setWhatIfResult] = useState<{ planA: any; planB: any } | null>(null);
  const [whatIfBusy, setWhatIfBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [ordRes, vehRes, drvRes, bizRes] = await Promise.all([
        apiFetch<{ orders: Order[] }>('/api/orders'),
        apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
        apiFetch<{ drivers: Driver[] }>('/api/drivers'),
        apiFetch<{ business: Business }>('/api/business'),
      ]);
      const pending = (ordRes.orders || []).filter((o) => o.status === 'pending' || o.status === 'confirmed');
      setOrders(pending);
      setVehicles(vehRes.vehicles || []);
      setDrivers(drvRes.drivers || []);
      setBusiness(bizRes.business);

      if (vehRes.vehicles?.length) {
        setSelectedVehicleId(vehRes.vehicles[0].id);
        setWhatIfVehicleA(vehRes.vehicles[0].id);
        setWhatIfVehicleB(vehRes.vehicles[1]?.id || vehRes.vehicles[0].id);
      }
      if (drvRes.drivers?.length) {
        setSelectedDriverId(drvRes.drivers[0].id);
      }
      if (pending.length > 0) {
        setSelectedOrderIds(pending.slice(0, Math.min(6, pending.length)).map((o) => o.id));
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const runClustering = async () => {
    setClusteringBusy(true);
    setError('');
    setProgressStage('Analyzing pending orders...');
    try {
      const res = await apiFetch('/api/optimize/cluster', {
        method: 'POST',
        body: JSON.stringify({ maxRadiusKm: 12 }),
      });
      setClusterData(res);
      setProgressStage('');
    } catch (err: any) {
      setError(err.message);
      setProgressStage('');
    } finally {
      setClusteringBusy(false);
    }
  };

  useEffect(() => {
    if (!loading && orders.length > 0 && !clusterData) {
      runClustering();
    }
  }, [loading, orders.length]);

  const handleCreateRouteFromCluster = async (cluster: any) => {
    setError('');
    setProgressStage(`Optimizing route for ${cluster.label}...`);
    try {
      const res = await apiFetch('/api/optimize/route', {
        method: 'POST',
        body: JSON.stringify({
          orderIds: cluster.orders.map((o: any) => o.id),
          vehicleId: cluster.recommendedVehicle?.id || selectedVehicleId || undefined,
          driverId: selectedDriverId || undefined,
          goal,
          routeName: `${cluster.label} Consolidated`,
        }),
      });
      setLastCreatedResult(res);
      setProgressStage('Optimization complete.');
      await loadAll();
      await runClustering();
      onRouteCreated?.();
    } catch (err: any) {
      setError(err.message);
      setProgressStage('');
    }
  };

  const handleManualOptimize = async () => {
    if (selectedOrderIds.length === 0) {
      setError('Select at least one pending order.');
      return;
    }
    setError('');
    setProgressStage(`Analyzing ${selectedOrderIds.length} orders and optimizing stops...`);
    try {
      const res = await apiFetch('/api/optimize/route', {
        method: 'POST',
        body: JSON.stringify({
          orderIds: selectedOrderIds,
          vehicleId: selectedVehicleId || undefined,
          driverId: selectedDriverId || undefined,
          goal,
        }),
      });
      setLastCreatedResult(res);
      setProgressStage('Optimization complete.');
      await loadAll();
      onRouteCreated?.();
    } catch (err: any) {
      setError(err.message);
      setProgressStage('');
    }
  };

  const handleRunWhatIf = async () => {
    if (selectedOrderIds.length === 0) return;
    setWhatIfBusy(true);
    setError('');
    try {
      const [planA, planB] = await Promise.all([
        apiFetch('/api/optimize/what-if', {
          method: 'POST',
          body: JSON.stringify({ orderIds: selectedOrderIds, vehicleId: whatIfVehicleA, goal }),
        }),
        apiFetch('/api/optimize/what-if', {
          method: 'POST',
          body: JSON.stringify({ orderIds: selectedOrderIds, vehicleId: whatIfVehicleB, goal }),
        }),
      ]);
      setWhatIfResult({ planA, planB });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setWhatIfBusy(false);
    }
  };

  const selectedWeight = orders
    .filter((o) => selectedOrderIds.includes(o.id))
    .reduce((s, o) => s + o.weight_kg, 0);
  const currentVehicle = vehicles.find((v) => v.id === selectedVehicleId);
  const maxCap = currentVehicle?.capacity_kg || 500;
  const utilizationPct = Math.round((selectedWeight / maxCap) * 100);
  const overCapacity = selectedWeight > maxCap;

  if (loading) {
    return <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  const depotCenter: [number, number] = [business?.depot_lat || 26.9255, business?.depot_lng || 81.1965];
  const mapPoints: MapMarkerPoint[] = [
    { id: 'depot', lat: depotCenter[0], lng: depotCenter[1], title: 'Dispatch Hub', type: 'depot' },
    ...orders.map((o) => ({
      id: o.id,
      lat: o.lat,
      lng: o.lng,
      title: `${o.order_code} · ${o.customer_name}`,
      subtitle: `${o.village} (${o.weight_kg} kg)`,
      type: 'order' as const,
      delayRisk: o.delay_risk,
    })),
  ];

  const createdPolyline: [number, number][] | undefined = lastCreatedResult?.stops?.length
    ? [
        depotCenter,
        ...lastCreatedResult.stops.map((s: any) => [s.lat, s.lng] as [number, number]),
        depotCenter,
      ]
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">AI Route & Load Optimization</h1>
          <p className="text-sm text-slate-500">
            Group nearby village deliveries, respect vehicle capacity, and minimize fuel and trip costs.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('grouping')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'grouping' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Smart Grouping
          </button>
          <button
            type="button"
            onClick={() => setSubTab('planner')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'planner' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Route & Load Planner
          </button>
          <button
            type="button"
            onClick={() => setSubTab('whatif')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'whatif' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            What-If Planning
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
      )}

      {progressStage && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center gap-2">
          {progressStage !== 'Optimization complete.' && <Loader2 className="w-4 h-4 animate-spin" />}
          {progressStage}
        </div>
      )}

      {/* Last Created Route Cost Comparison Banner */}
      {lastCreatedResult && (
        <div className="bg-white rounded-xl border border-emerald-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-900 font-bold">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              Route {lastCreatedResult.route.route_code} Generated ({lastCreatedResult.route.stops_count} stops)
            </div>
            <span className="text-xs font-mono-num text-emerald-800 font-semibold">
              {lastCreatedResult.optimization.costReductionPct}% Cost Reduction
            </span>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Existing Unclustered Plan</div>
              <div className="mt-1 text-lg font-bold font-mono-num text-slate-900">
                ₹{lastCreatedResult.optimization.baselineCostInr}
              </div>
              <div className="text-xs text-slate-500 font-mono-num">
                {lastCreatedResult.optimization.baselineDistanceKm} km total
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-xs text-emerald-800">AI Optimized Plan</div>
              <div className="mt-1 text-lg font-bold font-mono-num text-emerald-900">
                ₹{lastCreatedResult.optimization.estimatedCostInr}
              </div>
              <div className="text-xs text-emerald-800 font-mono-num">
                {lastCreatedResult.optimization.totalDistanceKm} km · {lastCreatedResult.optimization.estimatedDurationMin} min
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-white border border-slate-200">
              <div className="text-xs text-slate-500">Estimated Saving</div>
              <div className="mt-1 text-lg font-bold font-mono-num text-emerald-700">
                ₹{lastCreatedResult.optimization.estimatedSavingsInr}
              </div>
              <div className="text-xs text-slate-500">
                Vehicle Load: {lastCreatedResult.route.utilization_pct}%
              </div>
            </div>
          </div>

          {lastCreatedResult.optimization.reorderSuggestion && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {lastCreatedResult.optimization.reorderSuggestion}
            </div>
          )}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <p className="text-base font-semibold text-slate-900">No pending orders available to optimize.</p>
          <p className="text-sm text-slate-500 mt-1">Add new orders or view your active routes in Routes & Tracking.</p>
        </div>
      ) : (
        <>
          {subTab === 'grouping' && (
            <div className="space-y-6">
              {clusterData && (
                <div className="bg-emerald-900 text-white rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-emerald-200">AI Recommendation</div>
                    <h2 className="text-xl font-bold mt-1">
                      {clusterData.summary.totalOrders} orders can be consolidated into {clusterData.summary.recommendedRoutes} delivery routes.
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs text-emerald-100 font-mono-num">
                      <span>Trips reduced: {clusterData.summary.tripsReduced}</span>
                      <span>Distance saved: {clusterData.summary.totalDistanceSavedKm} km</span>
                      <span>Fuel saved: {clusterData.summary.totalFuelSavedLiters} L</span>
                      <span>Est. savings: ₹{clusterData.summary.totalCostSavedInr}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={runClustering}
                    disabled={clusteringBusy}
                    className="px-4 py-2 bg-white text-emerald-950 text-xs font-semibold rounded-lg hover:bg-emerald-50 shrink-0 cursor-pointer"
                  >
                    {clusteringBusy ? 'Recalculating...' : 'Refresh Clusters'}
                  </button>
                </div>
              )}

              <div className="grid lg:grid-cols-2 gap-6">
                {(clusterData?.clusters || []).map((c: any) => (
                  <div key={c.clusterId} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono-num font-semibold text-emerald-800">{c.clusterId}</span>
                        <span className="text-xs text-slate-500 font-mono-num">{c.orders.length} orders · {c.totalWeightKg} kg</span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 mt-1">{c.label}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Recommended Vehicle: {c.recommendedVehicle?.name || 'Default Fleet'} ({c.utilizationPct}% load)
                      </p>

                      <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                        {c.orders.map((o: any) => (
                          <div key={o.id} className="py-2 flex items-center justify-between text-xs">
                            <div>
                              <span className="font-mono-num font-semibold text-slate-800 mr-2">{o.order_code}</span>
                              <span className="text-slate-700">{o.customer_name}</span>
                              <span className="text-slate-400 ml-1">({o.village})</span>
                            </div>
                            <span className="font-mono-num text-slate-600">{o.weight_kg} kg</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
                      <div className="text-xs text-slate-600 font-mono-num">
                        {c.estimatedRouteDistanceKm} km · Saves <strong>₹{c.costSavedInr}</strong> ({c.distanceSavedKm} km saved)
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCreateRouteFromCluster(c)}
                        className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Create Route
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === 'planner' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">1. Optimization Priority</h2>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[
                      { id: 'cheapest', label: 'Cheapest Route' },
                      { id: 'fastest', label: 'Fastest Route' },
                      { id: 'balanced', label: 'Balanced Route' },
                      { id: 'min_distance', label: 'Minimum Distance' },
                    ].map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setGoal(g.id as any)}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left cursor-pointer ${
                          goal === g.id
                            ? 'bg-emerald-800 text-white border-emerald-800'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Assign Vehicle</label>
                    <select
                      value={selectedVehicleId}
                      onChange={(e) => setSelectedVehicleId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Auto-match capacity</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.capacity_kg} kg)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Assign Driver</label>
                    <select
                      value={selectedDriverId}
                      onChange={(e) => setSelectedDriverId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Plan without driver</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.status})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Smart Load Capacity Meter */}
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <PackageCheck className="w-4 h-4 text-emerald-800" />
                      Vehicle Load Capacity
                    </span>
                    <span className={`font-mono-num font-bold ${overCapacity ? 'text-red-700' : 'text-slate-900'}`}>
                      {selectedWeight} / {maxCap} kg ({utilizationPct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${overCapacity ? 'bg-red-600' : 'bg-emerald-700'}`}
                      style={{ width: `${Math.min(100, utilizationPct)}%` }}
                    />
                  </div>
                  {overCapacity && (
                    <p className="mt-1.5 text-xs text-red-700">
                      Selected cargo exceeds vehicle capacity. Deselect orders or pick a larger vehicle.
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700">Select Orders ({selectedOrderIds.length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedOrderIds(
                          selectedOrderIds.length === orders.length ? [] : orders.map((o) => o.id)
                        )
                      }
                      className="text-xs text-emerald-800 font-medium hover:underline cursor-pointer"
                    >
                      {selectedOrderIds.length === orders.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {orders.map((o) => (
                      <label key={o.id} className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.includes(o.id)}
                            onChange={(e) => {
                              if (e.target.checked) setSelectedOrderIds([...selectedOrderIds, o.id]);
                              else setSelectedOrderIds(selectedOrderIds.filter((id) => id !== o.id));
                            }}
                          />
                          <span className="font-mono-num font-semibold">{o.order_code}</span>
                          <span className="text-slate-700">{o.village}</span>
                        </span>
                        <span className="font-mono-num text-slate-500">{o.weight_kg} kg</span>
                      </label>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={overCapacity || selectedOrderIds.length === 0}
                  onClick={handleManualOptimize}
                  className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Route className="w-4 h-4" /> Generate Optimized Route
                </button>
              </div>

              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4">
                <h2 className="text-base font-bold text-slate-900 mb-3 px-1">Interactive Route Map</h2>
                <LeafletMap center={depotCenter} points={mapPoints} polyline={createdPolyline} heightClass="h-[460px]" />
              </div>
            </div>
          )}

          {subTab === 'whatif' && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <GitCompare className="w-5 h-5 text-emerald-800" />
                  What-If Vehicle & Cost Planning
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Compare the actual estimated cost, load utilization, and fuel impact of switching vehicles on your selected {selectedOrderIds.length} orders before dispatching.
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Option A Vehicle</label>
                  <select
                    value={whatIfVehicleA}
                    onChange={(e) => setWhatIfVehicleA(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.capacity_kg} kg · {v.mileage_kmpl} km/L)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Option B Vehicle</label>
                  <select
                    value={whatIfVehicleB}
                    onChange={(e) => setWhatIfVehicleB(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.capacity_kg} kg · {v.mileage_kmpl} km/L)
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleRunWhatIf}
                  disabled={whatIfBusy || selectedOrderIds.length === 0}
                  className="py-2.5 px-5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {whatIfBusy ? 'Calculating...' : 'Compare Plans'}
                </button>
              </div>

              {whatIfResult && (
                <div className="grid sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                  {[
                    { title: 'Plan A', plan: whatIfResult.planA },
                    { title: 'Plan B', plan: whatIfResult.planB },
                  ].map(({ title, plan }) => (
                    <div key={title} className="p-5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-slate-900">
                          {title}: {plan.vehicle?.name || 'Default Vehicle'}
                        </span>
                        {plan.exceedsCapacity && (
                          <span className="text-xs font-semibold text-red-700">Over Capacity</span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-slate-500">Estimated Cost</span>
                          <div className="text-lg font-bold font-mono-num text-slate-900">₹{plan.estimatedCostInr}</div>
                        </div>
                        <div>
                          <span className="text-slate-500">Utilization</span>
                          <div className="text-lg font-bold font-mono-num text-slate-900">{plan.utilizationPct}%</div>
                        </div>
                        <div>
                          <span className="text-slate-500">Route Distance</span>
                          <div className="font-semibold font-mono-num">{plan.totalDistanceKm} km</div>
                        </div>
                        <div>
                          <span className="text-slate-500">Est. Fuel & CO2</span>
                          <div className="font-semibold font-mono-num">{plan.fuelLiters} L · {plan.co2Kg} kg</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
