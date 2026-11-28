import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { LeafletMap, type MapMarkerPoint } from './LeafletMap';
import type { Business, Driver, Order, RouteRecord } from '../types';

interface MapsPlaceResult {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

interface SearchSourceResult {
  title: string;
  uri: string;
}

const ORDER_STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-slate-100 text-slate-800 border-slate-200',
  assigned: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  in_transit: 'bg-sky-50 text-sky-800 border-sky-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  delayed: 'bg-red-50 text-red-700 border-red-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
  returned: 'bg-orange-50 text-orange-800 border-orange-200',
};

function getOrderStepIndex(status: string): number {
  if (status === 'delivered') return 4;
  if (status === 'in_transit') return 3;
  if (status === 'assigned' || status === 'confirmed') return 2;
  return 1;
}

export function RoutesTrackingView({ canManage = true }: { canManage?: boolean }) {
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [business, setBusiness] = useState<Business | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [focusPointId, setFocusPointId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [statusActionBusy, setStatusActionBusy] = useState(false);

  // Grounding state (Google Maps + Google Search)
  const [mapsLoading, setMapsLoading] = useState(false);
  const [mapsData, setMapsData] = useState<{ summary: string; places: MapsPlaceResult[] } | null>(null);
  const [mapsError, setMapsError] = useState('');

  const [searchLoading, setSearchLoading] = useState(false);
  const [searchData, setSearchData] = useState<{ summary: string; sources: SearchSourceResult[] } | null>(null);
  const [searchError, setSearchError] = useState('');

  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    try {
      const [rteRes, ordRes, drvRes, bizRes] = await Promise.all([
        apiFetch<{ routes: RouteRecord[] }>('/api/routes'),
        apiFetch<{ orders: Order[] }>('/api/orders'),
        apiFetch<{ drivers: Driver[] }>('/api/drivers'),
        apiFetch<{ business: Business }>('/api/business'),
      ]);
      const routeList = rteRes.routes || [];
      const orderList = ordRes.orders || [];
      setRoutes(routeList);
      setOrders(orderList);
      setDrivers(drvRes.drivers || []);
      setBusiness(bizRes.business);
      setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

      setSelectedRouteId((prev) => {
        if (prev && routeList.some((r) => r.id === prev)) return prev;
        return routeList[0]?.id || '';
      });
      setSelectedOrderId((prev) => {
        if (prev && orderList.some((o) => o.id === prev)) return prev;
        return orderList[0]?.id || '';
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  // Real-time Firestore listeners when authenticated via Firebase, plus polling fallback
  useEffect(() => {
    const bizId = business?.id;
    const unsubs: Array<() => void> = [];

    if (auth.currentUser && bizId) {
      let debounceTimer: number | null = null;
      const triggerRefresh = () => {
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(() => {
          loadData(false);
        }, 350);
      };

      const ordersPath = `businesses/${bizId}/orders`;
      const routesPath = `businesses/${bizId}/routes`;
      const driversPath = `businesses/${bizId}/drivers`;

      unsubs.push(
        onSnapshot(
          collection(db, 'businesses', bizId, 'orders'),
          () => triggerRefresh(),
          (err) => handleFirestoreError(err, OperationType.LIST, ordersPath)
        ),
        onSnapshot(
          collection(db, 'businesses', bizId, 'routes'),
          () => triggerRefresh(),
          (err) => handleFirestoreError(err, OperationType.LIST, routesPath)
        ),
        onSnapshot(
          collection(db, 'businesses', bizId, 'drivers'),
          () => triggerRefresh(),
          (err) => handleFirestoreError(err, OperationType.LIST, driversPath)
        )
      );

      return () => {
        if (debounceTimer) window.clearTimeout(debounceTimer);
        unsubs.forEach((u) => u());
      };
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData(false);
      }
    }, 12000);

    return () => window.clearInterval(intervalId);
  }, [business?.id, loadData]);

  const handleStatusChange = async (routeId: string, status: string) => {
    await apiFetch(`/api/routes/${routeId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadData(false);
  };

  const handleAssignDriver = async (routeId: string, driverId: string) => {
    await apiFetch(`/api/routes/${routeId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ driver_id: driverId || null, status: driverId ? 'active' : 'planned' }),
    });
    await loadData(false);
  };

  const handleDeleteRoute = async (routeId: string) => {
    await apiFetch(`/api/routes/${routeId}`, { method: 'DELETE' });
    setSelectedRouteId('');
    setFocusPointId('');
    await loadData(false);
  };

  const handleQuickOrderStatus = async (orderId: string, nextStatus: 'in_transit' | 'delivered' | 'delayed') => {
    setStatusActionBusy(true);
    try {
      await apiFetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadData(false);
    } finally {
      setStatusActionBusy(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const matchesStatus =
        orderStatusFilter === 'all'
          ? true
          : orderStatusFilter === 'active'
          ? ['assigned', 'in_transit', 'confirmed'].includes(o.status)
          : o.status === orderStatusFilter;
      if (!matchesStatus) return false;
      if (!q) return true;
      return [o.order_code, o.customer_name, o.phone, o.village, o.package_type, o.landmark].some((field) =>
        String(field || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const trackedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || null,
    [orders, selectedOrderId, filteredOrders]
  );

  const trackedOrderRoute = useMemo(() => {
    if (!trackedOrder) return null;
    if (trackedOrder.route_id) {
      const direct = routes.find((r) => r.id === trackedOrder.route_id);
      if (direct) return direct;
    }
    return routes.find((r) => r.stops?.some((s) => s.order_id === trackedOrder.id)) || null;
  }, [trackedOrder, routes]);

  const trackedOrderStop = useMemo(() => {
    if (!trackedOrder || !trackedOrderRoute) return null;
    return trackedOrderRoute.stops.find((s) => s.order_id === trackedOrder.id) || null;
  }, [trackedOrder, trackedOrderRoute]);

  const filteredRoutes = routes.filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter));
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || filteredRoutes[0] || null;
  const depotCenter: [number, number] = [business?.depot_lat || 26.9255, business?.depot_lng || 81.1965];

  const handleSelectOrderToTrack = (order: Order) => {
    setSelectedOrderId(order.id);
    setMapsData(null);
    setMapsError('');
    setSearchData(null);
    setSearchError('');

    const matchedRoute =
      (order.route_id ? routes.find((r) => r.id === order.route_id) : undefined) ||
      routes.find((r) => r.stops?.some((s) => s.order_id === order.id));

    if (matchedRoute) {
      setSelectedRouteId(matchedRoute.id);
      const stop = matchedRoute.stops.find((s) => s.order_id === order.id);
      setFocusPointId(stop ? stop.id : `order_${order.id}`);
    } else {
      setFocusPointId(`order_${order.id}`);
    }
  };

  const handleLoadMapsContext = async () => {
    const targetLat = trackedOrder?.lat ?? selectedRoute?.stops?.[0]?.lat ?? depotCenter[0];
    const targetLng = trackedOrder?.lng ?? selectedRoute?.stops?.[0]?.lng ?? depotCenter[1];
    const targetVillage = trackedOrder?.village || selectedRoute?.stops?.[0]?.village || business?.location || '';
    const targetLabel = trackedOrder?.landmark || trackedOrder?.delivery_location || selectedRoute?.name || targetVillage;

    setMapsLoading(true);
    setMapsError('');
    try {
      const res = await apiFetch<{ summary: string; places: MapsPlaceResult[] }>('/api/tracking/maps-context', {
        method: 'POST',
        body: JSON.stringify({
          locationLabel: targetLabel,
          village: targetVillage,
          district: trackedOrder?.district || business?.district,
          lat: targetLat,
          lng: targetLng,
        }),
      });
      setMapsData(res);
    } catch (err: any) {
      setMapsError(err.message || 'Unable to load Google Maps context.');
    } finally {
      setMapsLoading(false);
    }
  };

  const handleLoadSearchAdvisory = async () => {
    const targetVillage = trackedOrder?.village || selectedRoute?.stops?.[0]?.village || business?.location || '';
    setSearchLoading(true);
    setSearchError('');
    try {
      const res = await apiFetch<{ summary: string; sources: SearchSourceResult[] }>('/api/tracking/search-advisory', {
        method: 'POST',
        body: JSON.stringify({
          village: targetVillage,
          district: trackedOrder?.district || business?.district || business?.location,
          state: business?.state,
          routeName: trackedOrderRoute?.name || selectedRoute?.name,
        }),
      });
      setSearchData(res);
    } catch (err: any) {
      setSearchError(err.message || 'Unable to check road and weather advisories.');
    } finally {
      setSearchLoading(false);
    }
  };

  const mapPoints: MapMarkerPoint[] = [
    { id: 'depot', lat: depotCenter[0], lng: depotCenter[1], title: `${business?.name || 'Dispatch Hub'}`, type: 'depot' },
  ];

  if (selectedRoute) {
    for (const s of selectedRoute.stops) {
      mapPoints.push({
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        title: `Stop #${s.stop_sequence} · ${s.order_code || ''} ${s.customer_name || s.village}`,
        subtitle: `${s.village}${s.landmark ? ` (${s.landmark})` : ''} · ${(s.order_status || s.status || 'pending').replace('_', ' ')} · ETA ${s.estimated_arrival}`,
        type: 'stop',
        sequence: s.stop_sequence,
        delayRisk: s.delay_risk,
        status: s.order_status || s.status,
      });
    }
    if (selectedRoute.driver_lat && selectedRoute.driver_lng) {
      mapPoints.push({
        id: 'driver_gps',
        lat: selectedRoute.driver_lat,
        lng: selectedRoute.driver_lng,
        title: `Driver: ${selectedRoute.driver_name || 'Assigned'}`,
        subtitle: selectedRoute.driver_location_at
          ? `Last known GPS: ${new Date(selectedRoute.driver_location_at).toLocaleTimeString()}`
          : 'Last known location',
        type: 'driver',
      });
    }
  }

  // Ensure the tracked product always appears on the map even if it is not yet in selectedRoute
  if (trackedOrder && (!selectedRoute || !selectedRoute.stops.some((s) => s.order_id === trackedOrder.id))) {
    mapPoints.push({
      id: `order_${trackedOrder.id}`,
      lat: trackedOrder.lat,
      lng: trackedOrder.lng,
      title: `${trackedOrder.order_code} · ${trackedOrder.customer_name}`,
      subtitle: `${trackedOrder.package_type} · ${trackedOrder.village} (${trackedOrder.status.replace('_', ' ')})`,
      type: 'order',
      status: trackedOrder.status,
      delayRisk: trackedOrder.delay_risk,
    });
  }

  const polyline: [number, number][] | undefined =
    selectedRoute && selectedRoute.stops.length > 0
      ? [
          depotCenter,
          ...selectedRoute.stops.map((s) => [s.lat, s.lng] as [number, number]),
          depotCenter,
        ]
      : trackedOrder
      ? [depotCenter, [trackedOrder.lat, trackedOrder.lng]]
      : undefined;

  if (loading) {
    return <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  const trackedStep = trackedOrder ? getOrderStepIndex(trackedOrder.status) : 1;
  const trackedRouteDriver = trackedOrderRoute?.driver_id
    ? drivers.find((d) => d.id === trackedOrderRoute.driver_id)
    : undefined;
  const trackedDriverLat = trackedOrderRoute?.driver_lat ?? trackedRouteDriver?.last_lat ?? null;
  const trackedDriverLng = trackedOrderRoute?.driver_lng ?? trackedRouteDriver?.last_lng ?? null;
  const trackedDriverAt = trackedOrderRoute?.driver_location_at ?? trackedRouteDriver?.last_location_at ?? null;

  return (
    <div className="space-y-6">
      {/* Header + Live Sync Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Routes & Live Delivery Tracking</h1>
          <p className="text-sm text-slate-500">
            Track ordered and delivered products in real time, inspect delivery proof, and monitor driver GPS coordinates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900">
            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
            Live Sync {lastUpdated ? `· ${lastUpdated}` : ''}
          </div>
          <button
            type="button"
            onClick={() => loadData(false)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Product / Order Live Tracker Panel */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-800" /> Track Ordered or Delivered Product
            </h2>
            <p className="text-xs text-slate-500">
              Search any order code, customer, product type, or village to view live delivery progress and map location.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Order ID, customer, product, village..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {[
                { key: 'all', label: 'All' },
                { key: 'pending', label: 'Ordered' },
                { key: 'active', label: 'In Progress' },
                { key: 'delivered', label: 'Delivered' },
                { key: 'delayed', label: 'Delayed' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setOrderStatusFilter(tab.key)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    orderStatusFilter === tab.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {orders.length === 0 ? (
          <div className="p-6 rounded-lg bg-slate-50 border border-slate-200 text-center text-sm text-slate-600">
            No orders available yet. Create an order or load sample data to track deliveries here.
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 gap-5">
            {/* Matching Orders Selector */}
            <div className="lg:col-span-5 max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {filteredOrders.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">No matching orders found for this filter.</div>
              ) : (
                filteredOrders.slice(0, 40).map((o) => {
                  const isSelected = trackedOrder?.id === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => handleSelectOrderToTrack(o)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-xs font-bold text-slate-900">{o.order_code}</span>
                          <span className="text-xs font-medium text-slate-700 truncate">{o.package_type}</span>
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {o.customer_name} · {o.village}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-semibold capitalize px-2 py-0.5 rounded-md border ${
                          ORDER_STATUS_STYLES[o.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {o.status.replace('_', ' ')}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Selected Order Live Timeline & Details */}
            <div className="lg:col-span-7">
              {trackedOrder ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num text-sm font-bold text-slate-900">{trackedOrder.order_code}</span>
                        <span
                          className={`text-xs font-semibold capitalize px-2 py-0.5 rounded-md border ${
                            ORDER_STATUS_STYLES[trackedOrder.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {trackedOrder.status.replace('_', ' ')}
                        </span>
                        <span className="text-xs font-medium text-slate-600">
                          {trackedOrder.package_type} ({trackedOrder.weight_kg} kg · Qty {trackedOrder.quantity})
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 mt-1">
                        {trackedOrder.customer_name} ·{' '}
                        <a href={`tel:${trackedOrder.phone}`} className="text-emerald-800 hover:underline font-mono-num">
                          {trackedOrder.phone}
                        </a>
                      </div>
                      <div className="text-xs text-slate-600 flex items-center gap-1.5 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                        <span>
                          {[trackedOrder.landmark, trackedOrder.village, trackedOrder.panchayat, trackedOrder.district]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${trackedOrder.lat},${trackedOrder.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-emerald-800" /> Google Maps
                      </a>
                      {canManage && trackedOrder.status !== 'delivered' && trackedOrder.status !== 'in_transit' && (
                        <button
                          type="button"
                          disabled={statusActionBusy}
                          onClick={() => handleQuickOrderStatus(trackedOrder.id, 'in_transit')}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white rounded-lg cursor-pointer"
                        >
                          Mark In Transit
                        </button>
                      )}
                      {canManage && trackedOrder.status !== 'delivered' && (
                        <button
                          type="button"
                          disabled={statusActionBusy}
                          onClick={() => handleQuickOrderStatus(trackedOrder.id, 'delivered')}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg cursor-pointer"
                        >
                          Mark Delivered
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4-Step Progress Bar */}
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {[
                      { step: 1, label: 'Order Placed', sub: trackedOrder.deadline ? `Due ${trackedOrder.deadline}` : 'Logged' },
                      {
                        step: 2,
                        label: 'Route Assigned',
                        sub: trackedOrderRoute ? trackedOrderRoute.route_code : 'Pending route',
                      },
                      {
                        step: 3,
                        label: 'In Transit',
                        sub:
                          trackedOrderStop?.estimated_arrival ||
                          trackedOrder.eta_predicted ||
                          (trackedOrderRoute?.driver_name ? trackedOrderRoute.driver_name : 'Awaiting dispatch'),
                      },
                      {
                        step: 4,
                        label: trackedOrder.status === 'delayed' ? 'Delayed' : 'Delivered',
                        sub: trackedOrder.delivered_at
                          ? new Date(trackedOrder.delivered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : trackedOrder.status === 'delivered'
                          ? 'Completed'
                          : 'Pending',
                      },
                    ].map((s) => {
                      const isDelayedEnd = s.step === 4 && (trackedOrder.status === 'delayed' || trackedOrder.status === 'failed');
                      const active = trackedStep >= s.step;
                      return (
                        <div
                          key={s.step}
                          className={`rounded-lg border p-2.5 text-xs ${
                            isDelayedEnd
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : active
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                              : 'bg-white border-slate-200 text-slate-500'
                          }`}
                        >
                          <div className="font-semibold flex items-center gap-1">
                            {isDelayedEnd ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            ) : active ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{s.label}</span>
                          </div>
                          <div className="text-[11px] opacity-80 truncate mt-0.5 font-mono-num">{s.sub}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Driver GPS & Proof of Delivery Info */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-white rounded-lg border border-slate-200 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Truck className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      {trackedOrderRoute ? (
                        <span>
                          Route <strong>{trackedOrderRoute.route_code}</strong> · Driver:{' '}
                          <strong>{trackedOrderRoute.driver_name || 'Unassigned'}</strong>
                          {trackedDriverLat !== null && trackedDriverLng !== null && trackedDriverAt
                            ? ` · GPS ${trackedDriverLat.toFixed(4)}, ${trackedDriverLng.toFixed(4)} (${new Date(trackedDriverAt).toLocaleTimeString()})`
                            : ''}
                        </span>
                      ) : (
                        <span>Not yet consolidated into a route — optimize pending orders to dispatch.</span>
                      )}
                    </div>

                    {trackedOrder.status === 'delivered' && (
                      <div className="text-emerald-800 font-medium">
                        {trackedOrder.proof_otp ? `OTP: ${trackedOrder.proof_otp}` : 'Confirmed'}
                        {trackedOrder.proof_notes ? ` · ${trackedOrder.proof_notes}` : ''}
                      </div>
                    )}
                  </div>

                  {/* Live Grounding Actions (Google Maps + Google Search) */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleLoadMapsContext}
                      disabled={mapsLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-lg cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-emerald-800" />
                      {mapsLoading ? 'Checking Google Maps...' : 'Google Maps Area & Landmarks'}
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadSearchAdvisory}
                      disabled={searchLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-lg cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-sky-700" />
                      {searchLoading ? 'Checking Road & Weather...' : 'Live Road & Weather Check'}
                    </button>
                  </div>

                  {(mapsError || mapsData) && (
                    <div className="rounded-lg border border-emerald-200 bg-white p-3 text-xs space-y-2">
                      <div className="font-bold text-emerald-900">Google Maps Location Context</div>
                      {mapsError ? (
                        <p className="text-red-600">{mapsError}</p>
                      ) : (
                        <>
                          <p className="text-slate-700 whitespace-pre-line">{mapsData?.summary}</p>
                          {mapsData?.places && mapsData.places.length > 0 && (
                            <div className="pt-1 border-t border-slate-100 space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-500 uppercase">Nearby Places on Google Maps</div>
                              <div className="flex flex-wrap gap-2">
                                {mapsData.places.map((p, idx) => (
                                  <a
                                    key={`${p.uri}-${idx}`}
                                    href={p.uri}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-medium"
                                  >
                                    <ExternalLink className="w-3 h-3" /> {p.title}
                                  </a>
                                ))}
                              </div>
                              {mapsData.places.some((p) => p.reviewSnippets && p.reviewSnippets.length > 0) && (
                                <div className="text-[11px] text-slate-500 space-y-0.5">
                                  {mapsData.places
                                    .flatMap((p) => p.reviewSnippets || [])
                                    .slice(0, 2)
                                    .map((snippet, sIdx) => (
                                      <div key={sIdx}>&ldquo;{snippet}&rdquo;</div>
                                    ))}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {(searchError || searchData) && (
                    <div className="rounded-lg border border-sky-200 bg-white p-3 text-xs space-y-2">
                      <div className="font-bold text-sky-900">Live Road & Weather Advisory (Google Search)</div>
                      {searchError ? (
                        <p className="text-red-600">{searchError}</p>
                      ) : (
                        <>
                          <p className="text-slate-700 whitespace-pre-line">{searchData?.summary}</p>
                          {searchData?.sources && searchData.sources.length > 0 && (
                            <div className="pt-1 border-t border-slate-100 flex flex-wrap gap-2">
                              {searchData.sources.map((src, idx) => (
                                <a
                                  key={`${src.uri}-${idx}`}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-medium"
                                >
                                  <ExternalLink className="w-3 h-3" /> {src.title}
                                </a>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Select an order from the list to inspect its live delivery timeline and map pin.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Route Filter + Route Map & Stop Sequence */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">Dispatch Routes & Map</h2>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {['all', 'active', 'planned', 'completed'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {routes.length === 0 ? (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-8 text-center flex flex-col justify-center">
            <p className="text-base font-semibold text-slate-900">No routes generated yet.</p>
            <p className="text-sm text-slate-500 mt-1">
              You can still track individual pending or delivered orders above. Go to AI Optimization to group orders into a route.
            </p>
          </div>
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4">
            <LeafletMap center={depotCenter} points={mapPoints} polyline={polyline} focusPointId={focusPointId} heightClass="h-[320px]" />
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            {filteredRoutes.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                No {statusFilter} routes found.
              </div>
            ) : (
              filteredRoutes.map((r) => (
                <div
                  key={r.id}
                  onClick={() => {
                    setSelectedRouteId(r.id);
                    setFocusPointId('');
                  }}
                  className={`bg-white rounded-xl border p-4 cursor-pointer transition-colors ${
                    selectedRoute?.id === r.id ? 'border-emerald-700 ring-1 ring-emerald-700' : 'border-slate-200 hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num text-sm font-bold text-slate-900">{r.route_code}</span>
                    <span className="text-xs font-semibold capitalize text-emerald-800">{r.status}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">{r.name}</div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500 font-mono-num">
                    <span>{r.stops_count} stops</span>
                    <span>{r.total_distance_km} km</span>
                    <span>₹{Math.round(r.estimated_cost_inr)}</span>
                    <span className="text-emerald-700">Saved ₹{Math.round(r.estimated_savings_inr)}</span>
                  </div>
                  <div className="mt-2 text-xs text-slate-600">
                    Vehicle: {r.vehicle_name || 'Unassigned'} · Driver: {r.driver_name || 'Unassigned'}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <LeafletMap center={depotCenter} points={mapPoints} polyline={polyline} focusPointId={focusPointId} heightClass="h-[360px]" />
            </div>

            {selectedRoute && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedRoute.route_code} · {selectedRoute.name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Goal: <span className="capitalize font-medium">{selectedRoute.optimization_goal.replace('_', ' ')}</span> · Load: {selectedRoute.total_weight_kg} kg ({selectedRoute.utilization_pct}%)
                    </p>
                    {selectedRoute.driver_name && (
                      <p className="text-xs text-slate-600 mt-1 flex items-center gap-1.5">
                        <Navigation className="w-3.5 h-3.5 text-blue-700" />
                        {selectedRoute.driver_location_at
                          ? `Last known GPS for ${selectedRoute.driver_name}: ${new Date(selectedRoute.driver_location_at).toLocaleString()}`
                          : `No real-time GPS ping received yet from ${selectedRoute.driver_name}`}
                      </p>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedRoute.driver_id || ''}
                        onChange={(e) => handleAssignDriver(selectedRoute.id, e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Assign driver...</option>
                        {drivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      {selectedRoute.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(selectedRoute.id, 'completed')}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-lg cursor-pointer"
                        >
                          Mark Completed
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRoute(selectedRoute.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Delete Route"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Stop Sequence Timeline */}
                <div className="divide-y divide-slate-100">
                  {selectedRoute.stops.map((s) => {
                    const liveStatus = (s.order_status || s.status || 'pending').toLowerCase();
                    const linkedOrder = orders.find((o) => o.id === s.order_id);
                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          if (linkedOrder) {
                            handleSelectOrderToTrack(linkedOrder);
                          } else {
                            setFocusPointId(s.id);
                          }
                        }}
                        className={`py-3 px-2 -mx-2 rounded-lg flex items-start justify-between gap-4 cursor-pointer transition-colors ${
                          focusPointId === s.id ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              liveStatus === 'delivered'
                                ? 'bg-green-600'
                                : liveStatus === 'in_transit'
                                ? 'bg-sky-600'
                                : liveStatus === 'delayed' || s.delay_risk === 'high'
                                ? 'bg-red-600'
                                : 'bg-emerald-800'
                            }`}
                          >
                            {liveStatus === 'delivered' ? '✓' : s.stop_sequence}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                              <span>
                                {s.order_code} · {s.customer_name}
                              </span>
                              <span
                                className={`text-[11px] font-semibold capitalize px-1.5 py-0.5 rounded border ${
                                  ORDER_STATUS_STYLES[liveStatus] || 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {liveStatus.replace('_', ' ')}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              {s.village}{s.panchayat ? `, ${s.panchayat}` : ''}{s.landmark ? ` · ${s.landmark}` : ''}
                            </div>
                            {s.instructions && (
                              <div className="text-xs text-slate-500 mt-0.5">Note: {s.instructions}</div>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-mono-num font-semibold text-slate-800 flex items-center justify-end gap-1">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            ETA {s.estimated_arrival}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {s.eta_confidence} confidence
                            {s.delivered_at ? ` · Delivered ${new Date(s.delivered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
