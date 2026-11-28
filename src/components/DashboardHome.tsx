import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Database,
  Leaf,
  Package,
  RefreshCw,
  Route,
  Sparkles,
  TrendingDown,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { LeafletMap, type MapMarkerPoint } from './LeafletMap';
import type { Business, Order, RouteRecord } from '../types';

interface DashboardHomeProps {
  onNavigate: (tab: string) => void;
  onOpenCopilot: () => void;
}

interface DashboardResponse {
  business: Business;
  kpis: {
    todaysOrders: number;
    pendingDeliveries: number;
    activeDeliveries: number;
    completedDeliveries: number;
    totalDistanceKm: number;
    estimatedDeliveryCostInr: number;
    aiOptimizedCostInr: number;
    estimatedSavingsInr: number;
    deliverySuccessRate: number;
    delayedDeliveries: number;
    vehicleUtilizationPct: number;
    fuelSavedLiters: number;
    distanceSavedKm: number;
    co2SavedKg: number;
    efficiencyScore: number;
    hasSampleData: boolean;
  };
  suggestions: string[];
  atRiskOrders: Order[];
  recentRoutes: RouteRecord[];
  clusterSummary: {
    totalOrders: number;
    recommendedRoutes: number;
    tripsReduced: number;
    totalDistanceSavedKm: number;
    totalCostSavedInr: number;
    totalFuelSavedLiters: number;
  };
}

export function DashboardHome({ onNavigate, onOpenCopilot }: DashboardHomeProps) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sampleBusy, setSampleBusy] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, ordRes] = await Promise.all([
        apiFetch<DashboardResponse>('/api/dashboard'),
        apiFetch<{ orders: Order[] }>('/api/orders'),
      ]);
      setData(dash);
      setOrders(ordRes.orders || []);
    } catch (err: any) {
      setError(err.message || 'We could not load your dashboard right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleLoadSample = async () => {
    setSampleBusy(true);
    try {
      await apiFetch('/api/sample-data/load', { method: 'POST' });
      await loadDashboard();
    } finally {
      setSampleBusy(false);
    }
  };

  const handleClearSample = async () => {
    setSampleBusy(true);
    try {
      await apiFetch('/api/sample-data', { method: 'DELETE' });
      await loadDashboard();
    } finally {
      setSampleBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
        <p className="text-sm text-slate-700">{error || 'Unable to load dashboard metrics.'}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" /> Retry
        </button>
      </div>
    );
  }

  const { business, kpis, suggestions, atRiskOrders, recentRoutes, clusterSummary } = data;

  const mapPoints: MapMarkerPoint[] = [
    {
      id: 'depot',
      lat: business.depot_lat,
      lng: business.depot_lng,
      title: `${business.name} (Dispatch Hub)`,
      subtitle: business.location,
      type: 'depot',
    },
    ...orders.slice(0, 40).map((o) => ({
      id: o.id,
      lat: o.lat,
      lng: o.lng,
      title: `${o.order_code} · ${o.customer_name}`,
      subtitle: `${o.village}${o.landmark ? ` (${o.landmark})` : ''} · ${o.weight_kg} kg`,
      type: 'order' as const,
      status: o.status,
      delayRisk: o.delay_risk,
    })),
  ];

  const kpiCards = [
    { label: "Today's Orders", value: kpis.todaysOrders, sub: 'Total recorded orders' },
    { label: 'Pending Deliveries', value: kpis.pendingDeliveries, sub: 'Ready for grouping' },
    { label: 'Active Deliveries', value: kpis.activeDeliveries, sub: 'Assigned or in transit' },
    { label: 'Completed Deliveries', value: kpis.completedDeliveries, sub: 'Successfully delivered' },
    { label: 'Total Route Distance', value: `${kpis.totalDistanceKm} km`, sub: 'Planned & active routes' },
    { label: 'Baseline Unoptimized Cost', value: `₹${kpis.estimatedDeliveryCostInr.toLocaleString('en-IN')}`, sub: 'Individual trip estimate' },
    { label: 'AI Optimized Cost', value: `₹${kpis.aiOptimizedCostInr.toLocaleString('en-IN')}`, sub: 'Consolidated route cost' },
    { label: 'Estimated Savings', value: `₹${kpis.estimatedSavingsInr.toLocaleString('en-IN')}`, sub: 'Saved via route consolidation', accent: 'text-emerald-800' },
    { label: 'Delivery Success Rate', value: `${kpis.deliverySuccessRate}%`, sub: 'Completed vs failed' },
    { label: 'Delayed / At-Risk', value: kpis.delayedDeliveries, sub: 'Flagged by delay engine', accent: kpis.delayedDeliveries > 0 ? 'text-red-700' : undefined },
    { label: 'Vehicle Utilization', value: `${kpis.vehicleUtilizationPct}%`, sub: 'Average load capacity used' },
    { label: 'Fuel & CO2 Saved (Est.)', value: `${kpis.fuelSavedLiters} L`, sub: `~${kpis.co2SavedKg} kg CO2 avoided` },
  ];

  return (
    <div className="space-y-6">
      {/* Top Action & Sample Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{business.name} Operations</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {business.location} · {business.business_type}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {kpis.hasSampleData ? (
            <button
              type="button"
              onClick={handleClearSample}
              disabled={sampleBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              {sampleBusy ? 'Removing...' : 'Remove [Sample] Data'}
            </button>
          ) : kpis.todaysOrders === 0 ? (
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={sampleBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              {sampleBusy ? 'Loading...' : 'Load Sample Rural Dataset'}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenCopilot}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" /> Ask RuralFlow Copilot
          </button>

          <button
            type="button"
            onClick={() => onNavigate('optimize')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
          >
            <Route className="w-3.5 h-3.5" /> Optimize Deliveries
          </button>
        </div>
      </div>

      {/* Empty State Prompt */}
      {kpis.todaysOrders === 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">You don&apos;t have any orders yet.</h2>
            <p className="text-sm text-slate-600 mt-1 max-w-xl">
              Add your first customer delivery order, upload a CSV sheet, or load the clearly labeled sample dataset (14 orders across 6 villages) to test order grouping and route optimization.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Add Your First Order
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={sampleBusy}
              className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-lg cursor-pointer"
            >
              Load Sample Dataset
            </button>
          </div>
        </div>
      )}

      {/* 12 Live KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-medium text-slate-500">{card.label}</div>
            <div className={`mt-1.5 text-2xl font-bold font-mono-num ${card.accent || 'text-slate-900'}`}>
              {card.value}
            </div>
            <div className="mt-1 text-xs text-slate-500 truncate">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Efficiency Score + AI Consolidation Recommendation */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">RuralFlow Efficiency Score</h2>
              <span className="text-xs text-slate-500">Live Operations Index</span>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-4xl font-bold font-mono-num text-emerald-800">{kpis.efficiencyScore}</span>
              <span className="text-sm text-slate-500 font-mono-num">/ 100</span>
            </div>
            <div className="mt-3 h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-700 rounded-full" style={{ width: `${kpis.efficiencyScore}%` }} />
            </div>

            <div className="mt-5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">Actionable Insights</div>
              {suggestions.length > 0 ? (
                suggestions.map((s, idx) => (
                  <p key={idx} className="text-xs text-slate-600 leading-relaxed py-2 border-t border-slate-100">
                    {s}
                  </p>
                ))
              ) : (
                <p className="text-xs text-slate-500">Your active delivery plans are well balanced.</p>
              )}
            </div>
          </div>

          {clusterSummary.totalOrders > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-700">
                <span className="font-semibold">{clusterSummary.totalOrders}</span> pending orders can consolidate into{' '}
                <span className="font-semibold text-emerald-800">{clusterSummary.recommendedRoutes} routes</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('optimize')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Review Groups <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Live Map Overview */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between mb-3 px-1">
            <div>
              <h2 className="text-base font-bold text-slate-900">Delivery Footprint Map</h2>
              <p className="text-xs text-slate-500">Hub and customer village locations</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('routes')}
              className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
            >
              View Active Routes
            </button>
          </div>
          <LeafletMap center={[business.depot_lat, business.depot_lng]} points={mapPoints} heightClass="h-[300px]" />
        </div>
      </div>

      {/* Delay Risk & Recent Routes */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Delay Risk Alerts</h2>
            </div>
            <button type="button" onClick={() => onNavigate('optimize')} className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer">
              Optimize Sequence
            </button>
          </div>
          {atRiskOrders.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No orders currently flagged for high delay risk.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {atRiskOrders.map((o) => (
                <div key={o.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {o.order_code} · {o.customer_name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {o.village} · Deadline {o.deadline || '17:00'}
                    </div>
                    {o.delay_reasons && (
                      <div className="text-xs text-amber-700 mt-1">{o.delay_reasons}</div>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-red-700 whitespace-nowrap">High Risk</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-800" />
              <h2 className="text-base font-bold text-slate-900">Recent Routes</h2>
            </div>
            <button type="button" onClick={() => onNavigate('routes')} className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer">
              All Routes
            </button>
          </div>
          {recentRoutes.length === 0 ? (
            <div className="py-4 text-sm text-slate-500">
              No routes generated yet. Group pending orders in AI Optimization to create your first route.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentRoutes.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {r.route_code} · {r.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                      {r.stops_count} stops · {r.total_distance_km} km · {r.utilization_pct}% load
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold font-mono-num text-emerald-800">
                      Saved ₹{Math.round(r.estimated_savings_inr)}
                    </div>
                    <div className="text-xs text-slate-500 capitalize">{r.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sustainability quick note */}
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Leaf className="w-5 h-5 text-emerald-700 shrink-0" />
          <p className="text-xs text-slate-600">
            Estimated consolidation reduced travel distance by <strong className="font-mono-num text-slate-900">{kpis.distanceSavedKm} km</strong> and avoided approximately <strong className="font-mono-num text-slate-900">{kpis.co2SavedKg} kg CO2</strong> (estimated from your configured vehicle mileage assumptions).
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('analytics')}
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          <TrendingDown className="w-3.5 h-3.5" /> View Sustainability Report
        </button>
      </div>
    </div>
  );
}
