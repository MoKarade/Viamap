import type {LatLngPoint, TrackPoint} from '../types/travel';

const EARTH_RADIUS_KM = 6371;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Generates an interpolated great-circle geodesic flight arc between two points.
 */
export function generateFlightArc(
  origin: LatLngPoint,
  destination: LatLngPoint,
  segments = 48,
): LatLngPoint[] {
  const lat1 = toRadians(origin.lat);
  const lng1 = toRadians(origin.lng);
  const lat2 = toRadians(destination.lat);
  const lng2 = toRadians(destination.lng);

  const d =
    2 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin((lat2 - lat1) / 2) ** 2 +
            Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2,
        ),
      ),
    );

  if (d < 1e-6) return [origin, destination];

  const points: LatLngPoint[] = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(lat1) * Math.cos(lng1) + B * Math.cos(lat2) * Math.cos(lng2);
    const y = A * Math.cos(lat1) * Math.sin(lng1) + B * Math.cos(lat2) * Math.sin(lng2);
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);
    const lat = (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI;
    const lng = (Math.atan2(y, x) * 180) / Math.PI;
    points.push({
      lat: Math.round(lat * 1e5) / 1e5,
      lng: Math.round(lng * 1e5) / 1e5,
    });
  }
  return points;
}

export function estimateFlightMetrics(origin: LatLngPoint, destination: LatLngPoint): {
  distanceMeters: number;
  durationMillis: number;
  co2Kg: number;
} {
  const distanceKm = haversineKm(origin, destination);
  // Typical commercial cruise speed ~840 km/h + 35 min taxi/climb/descent overhead
  const durationHours = distanceKm / 840 + 35 / 60;
  // Average passenger aviation CO2e ~0.115 kg/km (long haul) to 0.158 kg/km (short haul)
  const emissionFactor = distanceKm < 1500 ? 0.158 : 0.115;
  return {
    distanceMeters: Math.round(distanceKm * 1000),
    durationMillis: Math.round(durationHours * 3600 * 1000),
    co2Kg: Math.round(distanceKm * emissionFactor),
  };
}

export interface TrackStats {
  distanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  minElevationM: number | null;
  maxElevationM: number | null;
  durationMinutes: number;
  avgSpeedKmh: number;
  startedAt?: string;
  endedAt?: string;
}

export function computeTrackStats(points: TrackPoint[]): TrackStats {
  if (points.length === 0) {
    return {
      distanceKm: 0,
      elevationGainM: 0,
      elevationLossM: 0,
      minElevationM: null,
      maxElevationM: null,
      durationMinutes: 0,
      avgSpeedKmh: 0,
    };
  }

  let distanceKm = 0;
  let elevationGainM = 0;
  let elevationLossM = 0;
  let minEle: number | null = null;
  let maxEle: number | null = null;
  let prevEle: number | null = null;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (i > 0) {
      distanceKm += haversineKm(points[i - 1], pt);
    }
    if (typeof pt.ele === 'number' && Number.isFinite(pt.ele)) {
      if (minEle === null || pt.ele < minEle) minEle = pt.ele;
      if (maxEle === null || pt.ele > maxEle) maxEle = pt.ele;
      if (prevEle !== null) {
        const diff = pt.ele - prevEle;
        // 1.5m jitter filter to prevent GPS altitude noise inflation
        if (diff >= 1.5) elevationGainM += diff;
        else if (diff <= -1.5) elevationLossM += Math.abs(diff);
      }
      prevEle = pt.ele;
    }
  }

  const timestamps = points
    .map((p) => (p.ts ? Date.parse(p.ts) : Number.NaN))
    .filter((t) => Number.isFinite(t));

  let durationMinutes = 0;
  let startedAt: string | undefined;
  let endedAt: string | undefined;
  if (timestamps.length >= 2) {
    const first = timestamps[0];
    const last = timestamps[timestamps.length - 1];
    if (last > first) {
      durationMinutes = Math.round((last - first) / 60000);
      startedAt = new Date(first).toISOString();
      endedAt = new Date(last).toISOString();
    }
  }

  const avgSpeedKmh =
    durationMinutes > 0 ? Math.round((distanceKm / (durationMinutes / 60)) * 10) / 10 : 0;

  return {
    distanceKm: Math.round(distanceKm * 100) / 100,
    elevationGainM: Math.round(elevationGainM),
    elevationLossM: Math.round(elevationLossM),
    minElevationM: minEle !== null ? Math.round(minEle) : null,
    maxElevationM: maxEle !== null ? Math.round(maxEle) : null,
    durationMinutes,
    avgSpeedKmh,
    startedAt,
    endedAt,
  };
}

/**
 * Uniformly downsamples a GPS track to <= maxPoints while preserving start and end.
 */
export function downsamplePoints(points: TrackPoint[], maxPoints = 220): TrackPoint[] {
  if (points.length <= maxPoints) return points;
  const result: TrackPoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    result.push(points[Math.min(points.length - 1, idx)]);
  }
  return result;
}

function parseCoordinateString(raw: string): LatLngPoint | null {
  // Matches Google Timeline format "45.8326°, 6.8652°" or "geo:45.8326,6.8652"
  const cleaned = raw.replace(/^geo:/i, '').replace(/°/g, '');
  const parts = cleaned.split(',').map((s) => Number(s.trim()));
  if (
    parts.length >= 2 &&
    Number.isFinite(parts[0]) &&
    Number.isFinite(parts[1]) &&
    parts[0] >= -90 &&
    parts[0] <= 90 &&
    parts[1] >= -180 &&
    parts[1] <= 180
  ) {
    return {lat: parts[0], lng: parts[1]};
  }
  return null;
}

export interface ParsedTrackFile {
  name: string;
  sourceFormat: 'takeout' | 'gpx' | 'geojson';
  points: TrackPoint[];
  stats: TrackStats;
}

/**
 * Parses Google Takeout JSON (Records.json, Semantic Location History, Timeline.json),
 * GeoJSON, or GPX XML into a normalized track with exact coordinates and stats.
 */
export function parseTrackFile(rawText: string, fileName: string): ParsedTrackFile {
  const trimmed = rawText.trim();
  const baseName = fileName.replace(/\.(json|gpx|geojson|xml)$/i, '') || 'Trajet importé';

  // 1. GPX XML
  if (trimmed.startsWith('<') || fileName.toLowerCase().endsWith('.gpx')) {
    const points: TrackPoint[] = [];
    const trkptRegex =
      /<(?:trkpt|rtept|wpt)\b[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:trkpt|rtept|wpt)>|<(?:trkpt|rtept|wpt)\b[^>]*lon=["']([^"']+)["'][^>]*lat=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:trkpt|rtept|wpt)>|<(?:trkpt|rtept|wpt)\b[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*\/>/gi;

    let match: RegExpExecArray | null;
    while ((match = trkptRegex.exec(trimmed)) !== null) {
      const latStr = match[1] ?? match[5] ?? match[7];
      const lngStr = match[2] ?? match[4] ?? match[8];
      const body = match[3] ?? match[6] ?? '';
      const lat = Number(latStr);
      const lng = Number(lngStr);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const eleMatch = body.match(/<ele>([^<]+)<\/ele>/i);
      const timeMatch = body.match(/<time>([^<]+)<\/time>/i);
      const ele = eleMatch ? Number(eleMatch[1].trim()) : undefined;
      points.push({
        lat,
        lng,
        ...(typeof ele === 'number' && Number.isFinite(ele) ? {ele} : {}),
        ...(timeMatch ? {ts: timeMatch[1].trim()} : {}),
      });
    }

    const nameMatch = trimmed.match(/<name>([^<]+)<\/name>/i);
    return {
      name: nameMatch?.[1]?.trim() || baseName,
      sourceFormat: 'gpx',
      points,
      stats: computeTrackStats(points),
    };
  }

  // 2. JSON (Google Takeout or GeoJSON)
  let data: any;
  try {
    data = JSON.parse(trimmed);
  } catch {
    throw new Error('Fichier JSON ou GPX invalide. Vérifiez le format du fichier.');
  }

  // 2a. GeoJSON
  if (
    data?.type === 'FeatureCollection' ||
    data?.type === 'Feature' ||
    data?.type === 'LineString' ||
    data?.type === 'MultiLineString'
  ) {
    const points: TrackPoint[] = [];
    const extractCoords = (coords: any) => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        points.push({
          lng: coords[0],
          lat: coords[1],
          ...(typeof coords[2] === 'number' ? {ele: coords[2]} : {}),
        });
      } else {
        for (const item of coords) extractCoords(item);
      }
    };

    if (data.type === 'FeatureCollection' && Array.isArray(data.features)) {
      for (const f of data.features) {
        if (f?.geometry?.coordinates) extractCoords(f.geometry.coordinates);
      }
    } else if (data.type === 'Feature' && data.geometry?.coordinates) {
      extractCoords(data.geometry.coordinates);
    } else if (data.coordinates) {
      extractCoords(data.coordinates);
    }

    return {
      name: data?.properties?.name || baseName,
      sourceFormat: 'geojson',
      points,
      stats: computeTrackStats(points),
    };
  }

  // 2b. Google Takeout Records.json ({ locations: [{ latitudeE7, longitudeE7, altitude, timestamp }] })
  const points: TrackPoint[] = [];
  if (Array.isArray(data?.locations)) {
    for (const loc of data.locations) {
      const lat =
        typeof loc?.latitudeE7 === 'number'
          ? loc.latitudeE7 / 1e7
          : typeof loc?.lat === 'number'
            ? loc.lat
            : null;
      const lng =
        typeof loc?.longitudeE7 === 'number'
          ? loc.longitudeE7 / 1e7
          : typeof loc?.lng === 'number'
            ? loc.lng
            : null;
      if (lat === null || lng === null) continue;
      const ts =
        typeof loc.timestamp === 'string'
          ? loc.timestamp
          : loc.timestampMs
            ? new Date(Number(loc.timestampMs)).toISOString()
            : undefined;
      points.push({
        lat,
        lng,
        ...(typeof loc.altitude === 'number' ? {ele: loc.altitude} : {}),
        ...(ts ? {ts} : {}),
      });
    }
  }

  // 2c. Google Takeout Semantic Location History ({ timelineObjects: [...] })
  if (Array.isArray(data?.timelineObjects)) {
    for (const obj of data.timelineObjects) {
      const seg = obj?.activitySegment;
      if (seg) {
        if (typeof seg.startLocation?.latitudeE7 === 'number') {
          points.push({
            lat: seg.startLocation.latitudeE7 / 1e7,
            lng: seg.startLocation.longitudeE7 / 1e7,
            ts: seg.duration?.startTimestamp,
          });
        }
        const rawPts = seg.simplifiedRawPath?.points ?? [];
        for (const p of rawPts) {
          if (typeof p?.latE7 === 'number' && typeof p?.lngE7 === 'number') {
            points.push({
              lat: p.latE7 / 1e7,
              lng: p.lngE7 / 1e7,
              ts: p.timestamp,
            });
          }
        }
        const wpPts = seg.waypointPath?.waypoints ?? [];
        for (const wp of wpPts) {
          if (typeof wp?.latE7 === 'number' && typeof wp?.lngE7 === 'number') {
            points.push({lat: wp.latE7 / 1e7, lng: wp.lngE7 / 1e7});
          }
        }
        if (typeof seg.endLocation?.latitudeE7 === 'number') {
          points.push({
            lat: seg.endLocation.latitudeE7 / 1e7,
            lng: seg.endLocation.longitudeE7 / 1e7,
            ts: seg.duration?.endTimestamp,
          });
        }
      }
      const visit = obj?.placeVisit?.location;
      if (typeof visit?.latitudeE7 === 'number' && typeof visit?.longitudeE7 === 'number') {
        points.push({
          lat: visit.latitudeE7 / 1e7,
          lng: visit.longitudeE7 / 1e7,
          ts: obj.placeVisit?.duration?.startTimestamp,
        });
      }
    }
  }

  // 2d. Google Timeline on-device export ({ semanticSegments: [{ timelinePath: [{ point, time }] }] })
  if (Array.isArray(data?.semanticSegments)) {
    for (const seg of data.semanticSegments) {
      if (Array.isArray(seg?.timelinePath)) {
        for (const tp of seg.timelinePath) {
          if (typeof tp?.point === 'string') {
            const parsed = parseCoordinateString(tp.point);
            if (parsed) {
              points.push({...parsed, ...(typeof tp.time === 'string' ? {ts: tp.time} : {})});
            }
          }
        }
      }
      if (seg?.activity?.start?.latLng) {
        const parsed = parseCoordinateString(seg.activity.start.latLng);
        if (parsed) points.push({...parsed, ts: seg.startTime});
      }
      if (seg?.activity?.end?.latLng) {
        const parsed = parseCoordinateString(seg.activity.end.latLng);
        if (parsed) points.push({...parsed, ts: seg.endTime});
      }
    }
  }

  return {
    name: baseName,
    sourceFormat: 'takeout',
    points,
    stats: computeTrackStats(points),
  };
}

export function exportTrackToGpx(name: string, points: TrackPoint[]): string {
  const safeName = name.replace(/[<>&'"]/g, '');
  const trkpts = points
    .map((p) => {
      const eleTag = typeof p.ele === 'number' ? `<ele>${p.ele.toFixed(1)}</ele>` : '';
      const timeTag = p.ts ? `<time>${p.ts}</time>` : '';
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${eleTag}${timeTag}</trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Viamap" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${safeName}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
}

export function exportTrackToGeoJson(name: string, points: TrackPoint[]): string {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {name, exportedBy: 'Viamap'},
          geometry: {
            type: 'LineString',
            coordinates: points.map((p) =>
              typeof p.ele === 'number' ? [p.lng, p.lat, p.ele] : [p.lng, p.lat],
            ),
          },
        },
      ],
    },
    null,
    2,
  );
}

/**
 * Generates a realistic Chamonix -> Lac Blanc alpine hiking GPS trace for immediate
 * local testing of the Takeout/GPX track player and elevation chart.
 */
export function createSampleAlpineTrack(): ParsedTrackFile {
  const raw: Array<[number, number, number]> = [
    [45.9489, 6.8902, 1368],
    [45.9518, 6.8891, 1485],
    [45.9554, 6.8878, 1610],
    [45.9589, 6.8861, 1735],
    [45.9624, 6.8849, 1877],
    [45.9658, 6.8857, 1965],
    [45.9694, 6.8872, 2060],
    [45.9731, 6.8886, 2145],
    [45.9768, 6.8899, 2230],
    [45.9804, 6.8918, 2310],
    [45.9822, 6.8935, 2352],
    [45.9798, 6.8962, 2260],
    [45.9752, 6.8981, 2120],
    [45.9701, 6.8975, 1980],
    [45.9648, 6.8952, 1825],
    [45.9587, 6.8931, 1650],
    [45.9532, 6.8915, 1495],
    [45.9489, 6.8902, 1368],
  ];

  const startMs = Date.parse('2026-07-14T07:30:00Z');
  const points: TrackPoint[] = raw.map(([lat, lng, ele], i) => ({
    lat,
    lng,
    ele,
    ts: new Date(startMs + i * 14 * 60 * 1000).toISOString(),
  }));

  return {
    name: 'Boucle Lac Blanc — Chamonix (Exemple GPX)',
    sourceFormat: 'gpx',
    points,
    stats: computeTrackStats(points),
  };
}

export function formatDuration(durationMillis: number): string {
  const totalMinutes = Math.max(1, Math.round(durationMillis / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  return mins === 0 ? `${hours} h` : `${hours} h ${String(mins).padStart(2, '0')}`;
}

export function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) return `${Math.round(distanceMeters)} m`;
  const km = distanceMeters / 1000;
  return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}
