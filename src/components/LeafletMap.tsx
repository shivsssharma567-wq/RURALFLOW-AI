import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixed, Search } from 'lucide-react';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  type: 'depot' | 'order' | 'cluster' | 'driver' | 'stop';
  sequence?: number;
  status?: string;
  delayRisk?: string;
}

interface LeafletMapProps {
  center: [number, number];
  points: MapMarkerPoint[];
  polyline?: [number, number][];
  heightClass?: string;
  showSearch?: boolean;
  focusPointId?: string;
}

export function LeafletMap({
  center,
  points,
  polyline,
  heightClass = 'h-[400px]',
  showSearch = true,
  focusPointId,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const prevBoundsSigRef = useRef<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(containerRef.current);
    }

    return () => {
      window.clearTimeout(invalidateTimer);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      markersByIdRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    if (polyline && polyline.length >= 2) {
      L.polyline(polyline, {
        color: '#15803D',
        weight: 4,
        opacity: 0.85,
        dashArray: '8 6',
      }).addTo(group);
    }

    const boundsCoords: [number, number][] = [];
    const sigParts: string[] = [];

    for (const pt of points) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      boundsCoords.push([pt.lat, pt.lng]);
      sigParts.push(`${pt.id}:${pt.lat.toFixed(4)},${pt.lng.toFixed(4)}`);

      const isFocused = Boolean(focusPointId && pt.id === focusPointId);
      let bgColor = '#0F766E';
      let labelText = '';
      if (pt.type === 'depot') {
        bgColor = '#14532D';
        labelText = 'HUB';
      } else if (pt.type === 'driver') {
        bgColor = '#1D4ED8';
        labelText = 'DRV';
      } else if (pt.status === 'delivered') {
        bgColor = '#16A34A';
        labelText = pt.sequence !== undefined ? `${pt.sequence}✓` : '✓';
      } else if (pt.status === 'delayed' || pt.delayRisk === 'high') {
        bgColor = '#DC2626';
        labelText = pt.sequence !== undefined ? String(pt.sequence) : '!';
      } else if (pt.status === 'in_transit') {
        bgColor = '#0284C7';
        labelText = pt.sequence !== undefined ? String(pt.sequence) : '→';
      } else if (pt.sequence !== undefined) {
        bgColor = '#15803D';
        labelText = String(pt.sequence);
      }

      const showBadge =
        pt.type === 'depot' ||
        pt.type === 'driver' ||
        pt.sequence !== undefined ||
        pt.status === 'delivered' ||
        pt.status === 'in_transit' ||
        pt.status === 'delayed' ||
        pt.delayRisk === 'high' ||
        isFocused;

      const ringStyle = isFocused ? 'outline:3px solid #F59E0B;outline-offset:2px;' : '';
      const iconHtml = showBadge
        ? `<div style="background:${bgColor};color:#fff;font-weight:700;font-size:11px;min-width:26px;height:26px;padding:0 6px;border-radius:999px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);${ringStyle}">${labelText || '•'}</div>`
        : `<div style="background:${bgColor};width:14px;height:14px;border-radius:999px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);${ringStyle}"></div>`;

      const icon = L.divIcon({
        html: iconHtml,
        className: 'ruralflow-custom-pin',
        iconSize: showBadge ? [28, 28] : [14, 14],
        iconAnchor: showBadge ? [14, 14] : [7, 7],
      });

      const marker = L.marker([pt.lat, pt.lng], { icon, zIndexOffset: isFocused ? 500 : pt.type === 'driver' ? 400 : 0 }).addTo(group);
      const safeTitle = pt.title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const safeSub = (pt.subtitle || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      marker.bindPopup(`<div style="font-size:13px;line-height:1.4;"><strong>${safeTitle}</strong>${safeSub ? `<div style="color:#475569;margin-top:2px;">${safeSub}</div>` : ''}</div>`);
      markersByIdRef.current.set(pt.id, marker);
    }

    const nextSig = sigParts.sort().join('|');
    if (nextSig !== prevBoundsSigRef.current) {
      prevBoundsSigRef.current = nextSig;
      if (!focusPointId) {
        if (boundsCoords.length >= 2) {
          map.fitBounds(boundsCoords, { padding: [36, 36], maxZoom: 13 });
        } else if (boundsCoords.length === 1) {
          map.setView(boundsCoords[0], 12);
        } else {
          map.setView(center, 11);
        }
      }
    }

    if (focusPointId) {
      const targetPt = points.find((p) => p.id === focusPointId && Number.isFinite(p.lat) && Number.isFinite(p.lng));
      const targetMarker = markersByIdRef.current.get(focusPointId);
      if (targetPt) {
        map.flyTo([targetPt.lat, targetPt.lng], 13, { duration: 0.45 });
        if (targetMarker) {
          targetMarker.openPopup();
        }
      }
    }
  }, [points, polyline, center, focusPointId]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q || !mapRef.current) return;
    const match = points.find(
      (p) => p.title.toLowerCase().includes(q) || (p.subtitle || '').toLowerCase().includes(q)
    );
    if (match) {
      mapRef.current.flyTo([match.lat, match.lng], 14, { duration: 0.6 });
      markersByIdRef.current.get(match.id)?.openPopup();
    }
  };

  const handleResetView = () => {
    if (!mapRef.current) return;
    const coords = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map((p) => [p.lat, p.lng] as [number, number]);
    if (coords.length >= 2) {
      mapRef.current.fitBounds(coords, { padding: [36, 36], maxZoom: 13 });
    } else if (coords.length === 1) {
      mapRef.current.setView(coords[0], 12);
    } else {
      mapRef.current.setView(center, 11);
    }
  };

  return (
    <div className="relative w-full rounded-xl border border-slate-200 bg-slate-100 overflow-hidden">
      {showSearch && (
        <div className="absolute top-3 left-14 right-3 z-[400] flex items-center justify-between gap-2 pointer-events-none">
          <form onSubmit={handleSearch} className="pointer-events-auto flex items-center bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg shadow-sm px-2.5 py-1.5 max-w-xs w-full">
            <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find village, order, or stop..."
              className="text-xs text-slate-800 bg-transparent outline-none w-full"
            />
          </form>
          <button
            type="button"
            onClick={handleResetView}
            title="Fit all points"
            className="pointer-events-auto bg-white/95 hover:bg-white border border-slate-200 text-slate-700 rounded-lg p-2 shadow-sm transition-colors cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>
      )}
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      <div className="px-3 py-2 bg-white border-t border-slate-200 flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-900 inline-block" /> Dispatch Hub</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-700 inline-block" /> Planned Stop</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" /> In Transit</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-green-600 inline-block" /> Delivered</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" /> Delay Risk</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-700 inline-block" /> Driver GPS</span>
      </div>
    </div>
  );
}
