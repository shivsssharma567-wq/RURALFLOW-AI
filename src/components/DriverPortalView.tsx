import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Truck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Driver, Order, RouteRecord, User } from '../types';

interface OfflineQueueItem {
  id: string;
  orderId: string;
  status: string;
  proofOtp?: string;
  proofSignature?: string;
  proofPhotoData?: string;
  notes?: string;
  recordedAt: string;
}

export function DriverPortalView({ user }: { user: User }) {
  const cacheKey = `ruralflow_driver_cache_${user.id}`;
  const queueKey = `ruralflow_driver_queue_${user.id}`;

  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [deliveries, setDeliveries] = useState<Order[]>([]);
  const [driverProfileId, setDriverProfileId] = useState<string>('');
  const [availableDrivers, setAvailableDrivers] = useState<Driver[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [simulatedOfflineToggle, setSimulatedOfflineToggle] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [pendingQueue, setPendingQueue] = useState<OfflineQueueItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(queueKey) || '[]');
    } catch {
      return [];
    }
  });
  const [syncing, setSyncing] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');

  // Proof of Delivery Modal state
  const [proofOrder, setProofOrder] = useState<Order | null>(null);
  const [proofOtp, setProofOtp] = useState('');
  const [proofNotes, setProofNotes] = useState('');
  const [proofPhoto, setProofPhoto] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const effectiveOnline = isOnline && !simulatedOfflineToggle;

  const persistCache = (nextRoutes: RouteRecord[], nextDeliveries: Order[], syncedTime: string) => {
    try {
      localStorage.setItem(
        cacheKey,
        JSON.stringify({ routes: nextRoutes, deliveries: nextDeliveries, syncedAt: syncedTime })
      );
    } catch {
      // Ignore storage quota issues
    }
  };

  const fetchAssignments = async () => {
    try {
      const res = await apiFetch<{
        driverProfile: Driver | null;
        availableDrivers?: Driver[];
        routes: RouteRecord[];
        deliveries: Order[];
        syncedAt: string;
      }>('/api/driver/assignments');
      setRoutes(res.routes || []);
      setDeliveries(res.deliveries || []);
      setLastSyncedAt(res.syncedAt);
      const drvList = res.availableDrivers || [];
      setAvailableDrivers(drvList);
      if (res.driverProfile?.id) {
        setDriverProfileId(res.driverProfile.id);
        setSelectedDriverId(res.driverProfile.id);
      } else {
        setDriverProfileId('');
        setSelectedDriverId((prev) => prev || res.routes?.[0]?.driver_id || drvList[0]?.id || '');
      }
      persistCache(res.routes || [], res.deliveries || [], res.syncedAt);
    } catch {
      // Load from local offline cache if network fails
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached) {
          setRoutes(cached.routes || []);
          setDeliveries(cached.deliveries || []);
          setLastSyncedAt(cached.syncedAt || '');
        }
      } catch {}
    }
  };

  const syncPendingQueue = async (queueToSync: OfflineQueueItem[]) => {
    if (!effectiveOnline || queueToSync.length === 0) return;
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced: number; syncedAt: string }>('/api/driver/sync', {
        method: 'POST',
        body: JSON.stringify({ updates: queueToSync }),
      });
      localStorage.removeItem(queueKey);
      setPendingQueue([]);
      setLastSyncedAt(res.syncedAt);
      await fetchAssignments();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Load cached immediately for instant offline-first availability
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      if (cached) {
        setRoutes(cached.routes || []);
        setDeliveries(cached.deliveries || []);
        setLastSyncedAt(cached.syncedAt || '');
      }
    } catch {}

    if (effectiveOnline) {
      fetchAssignments();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Automatically sync when connectivity returns
  useEffect(() => {
    if (effectiveOnline && pendingQueue.length > 0) {
      syncPendingQueue(pendingQueue);
    }
  }, [effectiveOnline]);

  const queueOrApplyStatus = async (item: Omit<OfflineQueueItem, 'id' | 'recordedAt'>) => {
    const entry: OfflineQueueItem = {
      ...item,
      id: `q_${Date.now()}`,
      recordedAt: new Date().toISOString(),
    };

    // Optimistic local state + cache update so driver sees change offline immediately
    const updatedDeliveries = deliveries.map((d) =>
      d.id === item.orderId ? { ...d, status: item.status as Order['status'] } : d
    );
    setDeliveries(updatedDeliveries);
    persistCache(routes, updatedDeliveries, lastSyncedAt);

    if (effectiveOnline) {
      await syncPendingQueue([entry]);
    } else {
      const nextQ = [...pendingQueue, entry];
      setPendingQueue(nextQ);
      localStorage.setItem(queueKey, JSON.stringify(nextQ));
    }
  };

  const handleShareCurrentGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS is not supported by this browser.');
      return;
    }
    setGpsStatus('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          let targetDriverId = driverProfileId || selectedDriverId;
          if (!targetDriverId) {
            const assignments = await apiFetch<{
              driverProfile: { id: string } | null;
              availableDrivers?: Driver[];
              routes?: RouteRecord[];
            }>('/api/driver/assignments');
            targetDriverId =
              assignments.driverProfile?.id ||
              assignments.routes?.[0]?.driver_id ||
              assignments.availableDrivers?.[0]?.id ||
              '';
          }
          if (!targetDriverId) {
            setGpsStatus('Location captured locally. Add a driver in Fleet to publish live coordinates.');
            return;
          }
          await apiFetch(`/api/drivers/${targetDriverId}/location`, {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              consent: true,
            }),
          });
          setGpsStatus(`Live GPS shared (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
        } catch (err: any) {
          setGpsStatus(err.message);
        }
      },
      () => setGpsStatus('Location permission denied.')
    );
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofPhoto(reader.result.slice(0, 120000));
      }
    };
    reader.readAsDataURL(file);
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    drawingRef.current = true;
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const rect = canvasRef.current.getBoundingClientRect();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0F172A';
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const endDraw = () => {
    drawingRef.current = false;
  };

  const submitDeliveryProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proofOrder) return;
    const signatureData = canvasRef.current ? canvasRef.current.toDataURL('image/png') : '';
    await queueOrApplyStatus({
      orderId: proofOrder.id,
      status: 'delivered',
      proofOtp,
      proofSignature: signatureData,
      proofPhotoData: proofPhoto,
      notes: proofNotes,
    });
    setProofOrder(null);
    setProofOtp('');
    setProofNotes('');
    setProofPhoto('');
  };

  const formattedLastSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Not synced yet';

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-20 sm:pb-6">
      {/* Offline-First Connectivity Banner */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          effectiveOnline ? 'bg-white border-slate-200' : 'bg-amber-50 border-amber-300'
        }`}
      >
        <div className="flex items-center gap-3">
          {effectiveOnline ? (
            <Wifi className="w-5 h-5 text-emerald-700 shrink-0" />
          ) : (
            <WifiOff className="w-5 h-5 text-amber-800 shrink-0" />
          )}
          <div>
            <div className="text-sm font-bold text-slate-900">
              {effectiveOnline ? 'Connected · Field Cache Active' : 'Offline Mode'}
            </div>
            <div className="text-xs text-slate-600 font-mono-num">
              Last synchronized: {formattedLastSync}
              {pendingQueue.length > 0 && ` · ${pendingQueue.length} update(s) queued for auto-sync`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulatedOfflineToggle(!simulatedOfflineToggle)}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-lg cursor-pointer"
          >
            {simulatedOfflineToggle ? 'Reconnect Online' : 'Work Offline (Cached)'}
          </button>
          {effectiveOnline && (
            <button
              type="button"
              onClick={() => (pendingQueue.length > 0 ? syncPendingQueue(pendingQueue) : fetchAssignments())}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          )}
        </div>
      </div>

      {/* GPS Consent Action */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          Share your current GPS location only when on duty with explicit consent.
          {gpsStatus && <span className="ml-2 font-medium text-emerald-800">{gpsStatus}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!driverProfileId && availableDrivers.length > 0 && (
            <select
              value={selectedDriverId}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[40px]"
            >
              {availableDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  Driver: {d.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleShareCurrentGps}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 hover:bg-slate-50 rounded-lg min-h-[40px] cursor-pointer"
          >
            <Navigation className="w-3.5 h-3.5 text-blue-700" /> Share GPS Location
          </button>
        </div>
      </div>

      {/* Active Assigned Routes Summary */}
      {routes.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h2 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-2">
            <Truck className="w-4 h-4 text-emerald-800" /> Cached Assigned Routes
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {routes.map((r) => (
              <div key={r.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="font-mono-num font-bold text-slate-900">{r.route_code} · {r.name}</div>
                <div className="text-slate-600 mt-1">{r.stops_count} stops · {r.total_distance_km} km · {r.vehicle_name || 'Assigned Vehicle'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Today's Deliveries (Mobile-Friendly Large Touch Cards) */}
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Today&apos;s Deliveries ({deliveries.length})</h2>
        {deliveries.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">No assigned deliveries right now.</p>
            <p className="text-xs text-slate-500 mt-1">Assigned routes and stops will cache here automatically for offline access.</p>
          </div>
        ) : (
          deliveries.map((o) => (
            <div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono-num text-slate-500">
                    <span className="font-bold text-slate-900">{o.order_code}</span>
                    <span>·</span>
                    <span className="capitalize font-semibold text-emerald-800">{o.priority}</span>
                    <span>·</span>
                    <span>{o.deadline || '17:00'}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1">{o.customer_name}</h3>
                </div>
                <span
                  className={`text-xs font-semibold capitalize px-2.5 py-1 rounded-md border ${
                    o.status === 'delivered'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : o.status === 'in_transit'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {o.status.replace('_', ' ')}
                </span>
              </div>

              {/* Structured Rural Address Card for Driver */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-800 shrink-0" />
                  {o.landmark ? `${o.landmark}, ` : ''}{o.village}{o.panchayat ? `, ${o.panchayat} Panchayat` : ''}
                </div>
                {o.tehsil || o.district ? (
                  <div className="text-slate-600 pl-5">{[o.tehsil, o.district].filter(Boolean).join(', ')}</div>
                ) : null}
                {o.instructions && (
                  <div className="text-slate-700 pl-5 pt-1 font-medium">Instructions: {o.instructions}</div>
                )}
                <div className="text-slate-500 pl-5 font-mono-num">
                  Package: {o.package_type} · {o.weight_kg} kg ({o.payment_status.toUpperCase()})
                </div>
              </div>

              {/* Touch-Friendly 44px+ Action Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <a
                  href={`tel:${o.phone}`}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  <Phone className="w-4 h-4" /> Call Customer
                </a>
                <a
                  href={`https://www.openstreetmap.org/?mlat=${o.lat}&mlon=${o.lng}#map=15/${o.lat}/${o.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  <Navigation className="w-4 h-4" /> Open Route
                </a>
                {o.status !== 'in_transit' && o.status !== 'delivered' && (
                  <button
                    type="button"
                    onClick={() => queueOrApplyStatus({ orderId: o.id, status: 'in_transit' })}
                    className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    Start Delivery
                  </button>
                )}
                {o.status !== 'delivered' && (
                  <button
                    type="button"
                    onClick={() => setProofOrder(o)}
                    className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-xl cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Mark Delivered
                  </button>
                )}
                {o.status !== 'delivered' && (
                  <button
                    type="button"
                    onClick={() => queueOrApplyStatus({ orderId: o.id, status: 'delayed', notes: 'Reported delay in field' })}
                    className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl cursor-pointer"
                  >
                    <AlertCircle className="w-4 h-4" /> Report Problem
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Delivery Proof Bottom Sheet / Modal */}
      {proofOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Delivery Proof · {proofOrder.order_code}</h3>
              <button type="button" onClick={() => setProofOrder(null)} className="p-2 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={submitDeliveryProof} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Customer OTP (Optional)</label>
                <input
                  type="text"
                  placeholder="4 or 6-digit confirmation OTP"
                  value={proofOtp}
                  onChange={(e) => setProofOtp(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">Recipient Signature</label>
                  <button
                    type="button"
                    onClick={() => {
                      const c = canvasRef.current;
                      if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-900"
                  >
                    Clear
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={340}
                  height={110}
                  onPointerDown={startDraw}
                  onPointerMove={moveDraw}
                  onPointerUp={endDraw}
                  onPointerLeave={endDraw}
                  className="w-full border border-slate-300 rounded-lg bg-slate-50 touch-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Photo Proof (Optional)</label>
                <label className="flex items-center justify-center gap-2 w-full py-2.5 px-3 border border-dashed border-slate-300 rounded-lg text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
                  <Camera className="w-4 h-4" />
                  {proofPhoto ? 'Photo attached' : 'Capture / Upload Photo'}
                  <input type="file" accept="image/*" capture="environment" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Notes</label>
                <input
                  type="text"
                  placeholder="Handed over to shop owner"
                  value={proofNotes}
                  onChange={(e) => setProofNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                Confirm Delivery
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
