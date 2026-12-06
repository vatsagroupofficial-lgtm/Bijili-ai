import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

export interface MapComplaintPoint {
  id: number;
  complaint_code: string;
  title: string;
  category_slug: string;
  priority: string;
  status: string;
  district: string;
  locality: string;
  latitude: number;
  longitude: number;
  is_demo: number;
}

export interface LocalityDensityPoint {
  locality: string;
  district: string;
  total: number;
  critical_count: number;
  latitude: number;
  longitude: number;
}

interface ComplaintMapProps {
  markers?: MapComplaintPoint[];
  localities?: LocalityDensityPoint[];
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
  pickerMode?: boolean;
  selectedCoords?: { lat: number; lng: number } | null;
  onPickLocation?: (lat: number, lng: number) => void;
}

const PRIORITY_COLOR: Record<string, string> = {
  critical: '#dc2626',
  high: '#d97706',
  medium: '#2563eb',
  low: '#475569',
};

function buildSafePopup(point: MapComplaintPoint): HTMLElement {
  const container = document.createElement('div');
  container.style.minWidth = '190px';

  const codeEl = document.createElement('div');
  codeEl.style.fontWeight = '700';
  codeEl.style.fontSize = '12px';
  codeEl.textContent = `${point.complaint_code} · ${point.priority.toUpperCase()}`;

  const titleEl = document.createElement('div');
  titleEl.style.fontSize = '12px';
  titleEl.style.marginTop = '4px';
  titleEl.textContent = point.title;

  const metaEl = document.createElement('div');
  metaEl.style.fontSize = '11px';
  metaEl.style.marginTop = '6px';
  metaEl.style.opacity = '0.8';
  metaEl.textContent = `${point.locality}, ${point.district} · Status: ${point.status.replace(/_/g, ' ')}${
    point.is_demo ? ' · Demo Record' : ''
  }`;

  container.appendChild(codeEl);
  container.appendChild(titleEl);
  container.appendChild(metaEl);
  return container;
}

export function ComplaintMap({
  markers = [],
  localities = [],
  center = [20.2961, 85.8245],
  zoom = 8,
  heightClass = 'h-96',
  pickerMode = false,
  selectedCoords = null,
  onPickLocation,
}: ComplaintMapProps) {
  const [layerMode, setLayerMode] = useState<'both' | 'heatmap' | 'pins'>('both');
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickerMarkerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center,
      zoom,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (pickerMode && onPickLocation) {
        onPickLocation(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [pickerMode, onPickLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (!pickerMode && (layerMode === 'both' || layerMode === 'heatmap')) {
      for (const loc of localities) {
        if (!Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) continue;
        const heatRing = L.circle([loc.latitude, loc.longitude], {
          radius: Math.max(900, loc.total * 950),
          color: loc.critical_count > 0 ? '#dc2626' : '#1d4ed8',
          fillColor: loc.critical_count > 0 ? '#ef4444' : '#3b82f6',
          fillOpacity: layerMode === 'heatmap' ? 0.28 : 0.14,
          weight: 1,
        });
        const pop = document.createElement('div');
        pop.style.fontSize = '12px';
        pop.textContent = `${loc.locality} (${loc.district}): ${loc.total} items (${loc.critical_count} critical/emergency)`;
        heatRing.bindPopup(pop);
        heatRing.addTo(group);
      }
    }

    const bounds: Array<[number, number]> = [];
    if (!pickerMode && (layerMode === 'both' || layerMode === 'pins')) {
      for (const m of markers) {
        if (!Number.isFinite(m.latitude) || !Number.isFinite(m.longitude)) continue;
        bounds.push([m.latitude, m.longitude]);
        const color = PRIORITY_COLOR[m.priority] || '#2563eb';
        const marker = L.circleMarker([m.latitude, m.longitude], {
          radius: m.priority === 'critical' ? 8 : 6,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.92,
        });
        marker.bindPopup(buildSafePopup(m));
        marker.addTo(group);
      }
    }

    if (pickerMode && selectedCoords) {
      if (pickerMarkerRef.current) {
        pickerMarkerRef.current.remove();
      }
      pickerMarkerRef.current = L.circleMarker([selectedCoords.lat, selectedCoords.lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2,
        fillColor: '#1d4ed8',
        fillOpacity: 1,
      }).addTo(group);
      map.setView([selectedCoords.lat, selectedCoords.lng], Math.max(map.getZoom(), 11));
    } else if (!pickerMode && bounds.length > 1) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
    } else if (!pickerMode && bounds.length === 1) {
      map.setView(bounds[0], 12);
    }
  }, [markers, localities, pickerMode, selectedCoords, layerMode]);

  return (
    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E]">
      {!pickerMode && (
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1220] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Interactive Odisha Map (OpenStreetMap) · Critical (Red) / High (Amber) / Medium (Blue)
          </span>
          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'both', label: 'Pins + Density' },
              { id: 'heatmap', label: 'Density Zones' },
              { id: 'pins', label: 'Markers Only' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLayerMode(item.id as 'both' | 'heatmap' | 'pins')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  layerMode === item.id
                    ? 'bg-white dark:bg-[#111A2E] text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div ref={mapElRef} className={`w-full ${heightClass}`} />
    </div>
  );
}
