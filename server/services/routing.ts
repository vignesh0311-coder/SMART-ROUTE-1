import type { Junction, MatchedRouteJunction, RouteCalculationResult } from '../../shared/types.js';
import { getStore } from '../store.js';

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function compassDirection(lat1: number, lng1: number, lat2: number, lng2: number): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  const bearing = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const dirs = [
    'Northbound',
    'Northeastbound',
    'Eastbound',
    'Southeastbound',
    'Southbound',
    'Southwestbound',
    'Westbound',
    'Northwestbound',
  ];
  return dirs[Math.round(bearing / 45) % 8];
}

function pointToSegmentDistanceMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): { distanceM: number; t: number } {
  const cosLat = Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  const px = pLng * cosLat;
  const py = pLat;
  const ax = aLng * cosLat;
  const ay = aLat;
  const bx = bLng * cosLat;
  const by = bLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }
  const projLng = aLng + t * (bLng - aLng);
  const projLat = aLat + t * (bLat - aLat);
  return {
    distanceM: haversineMeters(pLat, pLng, projLat, projLng),
    t,
  };
}

function computeFallbackCorridor(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  junctions: Junction[]
): { coordinates: [number, number][]; distanceKm: number; estimatedMinutes: number } {
  const totalDirect = haversineMeters(startLat, startLng, endLat, endLng);
  const candidates = junctions
    .map((j) => {
      const seg = pointToSegmentDistanceMeters(j.lat, j.lng, startLat, startLng, endLat, endLng);
      const fromStart = haversineMeters(startLat, startLng, j.lat, j.lng);
      return { junction: j, segDist: seg.distanceM, t: seg.t, fromStart };
    })
    .filter((c) => c.t > 0.05 && c.t < 0.95 && c.segDist < Math.max(3500, totalDirect * 0.35))
    .sort((a, b) => a.t - b.t)
    .slice(0, 4);

  const waypoints: [number, number][] = [
    [startLat, startLng],
    ...candidates.map((c): [number, number] => [c.junction.lat, c.junction.lng]),
    [endLat, endLng],
  ];

  const coords: [number, number][] = [];
  let totalMeters = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [lat1, lng1] = waypoints[i];
    const [lat2, lng2] = waypoints[i + 1];
    totalMeters += haversineMeters(lat1, lng1, lat2, lng2);
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const ratio = s / steps;
      coords.push([lat1 + (lat2 - lat1) * ratio, lng1 + (lng2 - lng1) * ratio]);
    }
  }
  coords.push(waypoints[waypoints.length - 1]);

  const distanceKm = Math.round((totalMeters / 1000) * 100) / 100;
  const estimatedMinutes = Math.max(2, Math.round((distanceKm / 36) * 60));

  return { coordinates: coords, distanceKm, estimatedMinutes };
}

export async function calculateEmergencyRoute(params: {
  startLat: number;
  startLng: number;
  startLabel: string;
  hospitalId: string;
}): Promise<RouteCalculationResult> {
  const store = await getStore();
  const hospital = await store.getHospitalById(params.hospitalId);
  if (!hospital) {
    throw new Error('Selected destination hospital was not found.');
  }

  const junctions = await store.listJunctions();

  let coordinates: [number, number][] = [];
  let distanceKm = 0;
  let estimatedMinutes = 0;
  let routeSource: 'osrm' | 'corridor_fallback' = 'corridor_fallback';

  const osrmBase = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
  const osrmUrl = `${osrmBase}/route/v1/driving/${params.startLng},${params.startLat};${hospital.lng},${hospital.lat}?overview=full&geometries=geojson`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const response = await fetch(osrmUrl, { signal: controller.signal });
    clearTimeout(timeout);
    if (response.ok) {
      const json = (await response.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates?: [number, number][] };
        }>;
      };
      const best = json.routes?.[0];
      if (json.code === 'Ok' && best?.geometry?.coordinates && best.geometry.coordinates.length >= 2) {
        coordinates = best.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        distanceKm = Math.round((best.distance / 1000) * 100) / 100;
        estimatedMinutes = Math.max(1, Math.round(best.duration / 60));
        routeSource = 'osrm';
      }
    }
  } catch {
    // Fallback handled cleanly below when OSRM is unreachable or offline
  }

  if (coordinates.length < 2) {
    const fallback = computeFallbackCorridor(
      params.startLat,
      params.startLng,
      hospital.lat,
      hospital.lng,
      junctions
    );
    coordinates = fallback.coordinates;
    distanceKm = fallback.distanceKm;
    estimatedMinutes = fallback.estimatedMinutes;
    routeSource = 'corridor_fallback';
  }

  const cumulativeM: number[] = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cumulativeM.push(
      cumulativeM[i - 1] +
        haversineMeters(coordinates[i - 1][0], coordinates[i - 1][1], coordinates[i][0], coordinates[i][1])
    );
  }

  const CORRIDOR_MATCH_THRESHOLD_M = 1400;
  const matched: Array<MatchedRouteJunction & { sortDist: number }> = [];

  for (const j of junctions) {
    let bestDist = Infinity;
    let bestSegIdx = 0;
    let bestT = 0;

    for (let i = 0; i < coordinates.length - 1; i++) {
      const seg = pointToSegmentDistanceMeters(
        j.lat,
        j.lng,
        coordinates[i][0],
        coordinates[i][1],
        coordinates[i + 1][0],
        coordinates[i + 1][1]
      );
      if (seg.distanceM < bestDist) {
        bestDist = seg.distanceM;
        bestSegIdx = i;
        bestT = seg.t;
      }
    }

    if (bestDist <= CORRIDOR_MATCH_THRESHOLD_M) {
      const segLen = cumulativeM[bestSegIdx + 1] - cumulativeM[bestSegIdx];
      const alongM = cumulativeM[bestSegIdx] + segLen * bestT;
      const dir = compassDirection(
        coordinates[bestSegIdx][0],
        coordinates[bestSegIdx][1],
        coordinates[bestSegIdx + 1][0],
        coordinates[bestSegIdx + 1][1]
      );
      matched.push({
        junctionId: j.id,
        code: j.code,
        name: j.name,
        lat: j.lat,
        lng: j.lng,
        sequenceOrder: 0,
        distanceFromRouteM: Math.round(bestDist),
        distanceFromStartKm: Math.round((alongM / 1000) * 100) / 100,
        direction: dir,
        connectionMode: j.connectionMode,
        sortDist: alongM,
      });
    }
  }

  matched.sort((a, b) => a.sortDist - b.sortDist);

  const orderedJunctions: MatchedRouteJunction[] = matched.map((m, idx) => ({
    junctionId: m.junctionId,
    code: m.code,
    name: m.name,
    lat: m.lat,
    lng: m.lng,
    sequenceOrder: idx + 1,
    distanceFromRouteM: m.distanceFromRouteM,
    distanceFromStartKm: m.distanceFromStartKm,
    direction: m.direction,
    connectionMode: m.connectionMode,
  }));

  return {
    startLat: params.startLat,
    startLng: params.startLng,
    startLabel: params.startLabel,
    hospitalId: hospital.id,
    hospitalName: hospital.name,
    hospitalLat: hospital.lat,
    hospitalLng: hospital.lng,
    distanceKm,
    estimatedMinutes,
    routeSource,
    coordinates,
    matchedJunctions: orderedJunctions,
  };
}
