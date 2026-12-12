import type { WeatherType } from './weatherSim';
import type { BiomeType } from './world';

export type GeoPlaceArchetype =
  | 'landmark'
  | 'skyscraper'
  | 'park'
  | 'civic'
  | 'worship'
  | 'shop'
  | 'transit'
  | 'arena'
  | 'waterfront';

export type GeoArchStyle = 'european' | 'asian' | 'modern' | 'desert' | 'nordic' | 'coastal';

export type GeoUrbanDensity = 'metropolis' | 'town' | 'nature';

export interface GeoTrackingVector {
  placeId: string;
  name: string;
  archetype: GeoPlaceArchetype;
  color: string;
  distanceMeters: number;
  distanceBlocks: number;
  bearingDeg: number;
  x: number;
  z: number;
}

export interface GeoAerialTourStop {
  x: number;
  yOffset: number;
  z: number;
  lookX: number;
  lookZ: number;
  caption: string;
}

export interface GeoLatLng {
  lat: number;
  lng: number;
}

export interface RawGeoPlaceInput {
  id?: string;
  name: string;
  lat: number;
  lng: number;
  primaryType?: string;
  types?: string[];
  rating?: number;
}

export interface GeoEnvironmentSnapshot {
  source: 'google-weather' | 'solar-fallback';
  temperatureC: number | null;
  conditionType: string;
  conditionText: string | null;
  isDaytime: boolean;
  localHour: number;
  localTimeLabel: string;
  timeZoneId: string | null;
  minecraftWeather: WeatherType;
  minecraftTimeOfDay: number;
}

export interface GeoWorldPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Minecraft block X relative to origin (0, 0). +X = East */
  x: number;
  /** Minecraft block Z relative to origin (0, 0). -Z = North */
  z: number;
  /** Real-world distance from center in meters */
  distanceMeters: number;
  archetype: GeoPlaceArchetype;
  primaryType?: string;
  rating?: number;
  color: string;
  footprintRadius: number;
}

export interface GeoWorldProfile {
  seed: string;
  placeName: string;
  address?: string;
  centerLat: number;
  centerLng: number;
  metersPerBlock: number;
  radiusBlocks: number;
  gridSize: number;
  /** Relief vertical exaggeration multiplier (1.0 = realistic, 1.7 = dramatic) */
  reliefScale: number;
  /** Whether to carve real river/valley water channels in detected low-lying basins */
  carveRiverValley: boolean;
  /** Threshold elevation in meters below which inland river valley water is carved */
  riverWaterElevM: number | null;
  /** Row-major real-world elevations in meters: idx = gz * gridSize + gx (gz=0 is north -radius, gx=0 is west -radius) */
  elevationGrid: number[];
  hasRealElevation: boolean;
  minElevationM: number;
  maxElevationM: number;
  centerElevationM: number;
  baseBiome: BiomeType;
  archStyle: GeoArchStyle;
  urbanDensity: GeoUrbanDensity;
  isCoastal: boolean;
  isUrban: boolean;
  places: GeoWorldPlace[];
  routePoints: Array<{ x: number; z: number }>;
  routeSummary?: string;
  environment: GeoEnvironmentSnapshot | null;
  syncEnvironment: boolean;
}

export interface BuildGeoWorldProfileInput {
  seed: string;
  placeName: string;
  address?: string;
  centerLat: number;
  centerLng: number;
  metersPerBlock?: number;
  radiusBlocks?: number;
  gridSize?: number;
  reliefScale?: number;
  carveRiverValley?: boolean;
  elevationSamples?: number[] | null;
  nearbyPlaces?: RawGeoPlaceInput[];
  routeLatLngs?: GeoLatLng[];
  routeSummary?: string;
  environment?: GeoEnvironmentSnapshot | null;
  syncEnvironment?: boolean;
}

export const GEO_SEA_LEVEL_BLOCK = 22;
export const GEO_MAX_TERRAIN_Y = 55;
export const GEO_MIN_TERRAIN_Y = 7;

const METERS_PER_DEGREE_LAT = 111_320;

export function latLngDeltaToBlockOffset(
  centerLat: number,
  centerLng: number,
  lat: number,
  lng: number,
  metersPerBlock: number,
): { x: number; z: number } {
  const safeScale = Math.max(0.5, metersPerBlock);
  const cosLat = Math.max(0.12, Math.cos((centerLat * Math.PI) / 180));
  const northMeters = (lat - centerLat) * METERS_PER_DEGREE_LAT;
  const eastMeters = (lng - centerLng) * METERS_PER_DEGREE_LAT * cosLat;
  // In Minecraft: +X is East, -Z is North
  return {
    x: Math.round(eastMeters / safeScale) || 0,
    z: Math.round(-northMeters / safeScale) || 0,
  };
}

export function blockOffsetToLatLng(
  centerLat: number,
  centerLng: number,
  x: number,
  z: number,
  metersPerBlock: number,
): GeoLatLng {
  const safeScale = Math.max(0.5, metersPerBlock);
  const cosLat = Math.max(0.12, Math.cos((centerLat * Math.PI) / 180));
  const northMeters = -z * safeScale;
  const eastMeters = x * safeScale;
  const lat = Math.max(-89.9999, Math.min(89.9999, centerLat + northMeters / METERS_PER_DEGREE_LAT));
  let lng = centerLng + eastMeters / (METERS_PER_DEGREE_LAT * cosLat);
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;
  return { lat, lng };
}

/**
 * Generates row-major sample coordinates covering [-radiusBlocks, +radiusBlocks] on X (West->East)
 * and [-radiusBlocks, +radiusBlocks] on Z (North->South) for Google Maps ElevationService.
 */
export function buildElevationSampleCoords(
  centerLat: number,
  centerLng: number,
  gridSize: number,
  radiusBlocks: number,
  metersPerBlock: number,
): GeoLatLng[] {
  const n = Math.max(2, Math.min(15, Math.floor(gridSize)));
  const coords: GeoLatLng[] = [];
  for (let gz = 0; gz < n; gz++) {
    const z = -radiusBlocks + (gz / (n - 1)) * (radiusBlocks * 2);
    for (let gx = 0; gx < n; gx++) {
      const x = -radiusBlocks + (gx / (n - 1)) * (radiusBlocks * 2);
      coords.push(blockOffsetToLatLng(centerLat, centerLng, x, z, metersPerBlock));
    }
  }
  return coords;
}

export function mapGoogleWeatherToMinecraft(
  conditionType: string | null | undefined,
  temperatureC?: number | null,
): WeatherType {
  const t = (conditionType || 'CLEAR').toUpperCase();
  if (
    t.includes('SNOW') ||
    t.includes('SLEET') ||
    t.includes('BLIZZARD') ||
    t.includes('FLURR') ||
    t.includes('ICE') ||
    t.includes('FREEZING')
  ) {
    return 'snow';
  }
  if (
    t.includes('RAIN') ||
    t.includes('SHOWER') ||
    t.includes('DRIZZLE') ||
    t.includes('THUNDER') ||
    t.includes('STORM') ||
    t.includes('HAIL')
  ) {
    return typeof temperatureC === 'number' && temperatureC <= 0 ? 'snow' : 'rain';
  }
  return 'clear';
}

/**
 * Maps local 24h clock hour (0..24) to MinecraftEngine sky.timeOfDay:
 * 0.00 = 06:00 sunrise, 0.25 = 12:00 noon, 0.50 = 18:00 sunset, 0.75 = 00:00 midnight.
 */
export function localHourToMinecraftTimeOfDay(localHour: number): number {
  const normalized = ((localHour % 24) + 24) % 24;
  return (((normalized - 6) / 24) % 1 + 1) % 1;
}

export function estimateSolarLocalHour(lng: number, nowDate: Date = new Date()): number {
  const utcHours = nowDate.getUTCHours() + nowDate.getUTCMinutes() / 60;
  return (((utcHours + lng / 15) % 24) + 24) % 24;
}

export function getGeoArchetypeHeight(archetype: GeoPlaceArchetype): number {
  switch (archetype) {
    case 'landmark':
      return 16;
    case 'skyscraper':
      return 15;
    case 'worship':
      return 13;
    case 'arena':
      return 8;
    case 'civic':
      return 7;
    case 'park':
      return 6;
    case 'transit':
      return 5;
    case 'shop':
      return 5;
    case 'waterfront':
      return 4;
  }
}

export function getGeoArchetypeLabelRu(archetype: GeoPlaceArchetype): string {
  switch (archetype) {
    case 'landmark':
      return 'Достопримеч.';
    case 'skyscraper':
      return 'Высотка / Отель';
    case 'park':
      return 'Парк';
    case 'civic':
      return 'Музей / Обществ.';
    case 'worship':
      return 'Храм';
    case 'transit':
      return 'Станция';
    case 'arena':
      return 'Стадион';
    case 'waterfront':
      return 'Набережная';
    case 'shop':
      return 'Кафе / Магазин';
  }
}

export function classifyPlaceArchetype(
  primaryType?: string,
  types: string[] = [],
): { archetype: GeoPlaceArchetype; color: string; footprintRadius: number } {
  const all = new Set(
    [primaryType, ...types]
      .filter((t): t is string => typeof t === 'string' && t.length > 0)
      .map((t) => t.toLowerCase()),
  );

  const hasAny = (candidates: string[]) => candidates.some((c) => all.has(c));

  if (
    hasAny([
      'tourist_attraction',
      'historical_landmark',
      'monument',
      'observation_deck',
      'castle',
      'fortress',
      'tower',
      'cultural_landmark',
      'sculpture',
    ])
  ) {
    return { archetype: 'landmark', color: '#facc15', footprintRadius: 4 };
  }

  if (
    hasAny([
      'hotel',
      'resort_hotel',
      'lodging',
      'shopping_mall',
      'department_store',
      'corporate_office',
      'convention_center',
      'apartment_building',
      'condominium_complex',
    ])
  ) {
    return { archetype: 'skyscraper', color: '#a78bfa', footprintRadius: 4 };
  }

  if (
    hasAny([
      'park',
      'national_park',
      'botanical_garden',
      'garden',
      'playground',
      'hiking_area',
      'dog_park',
      'plaza',
      'zoo',
    ])
  ) {
    return { archetype: 'park', color: '#4ade80', footprintRadius: 5 };
  }

  if (
    hasAny([
      'church',
      'cathedral',
      'mosque',
      'synagogue',
      'hindu_temple',
      'place_of_worship',
      'buddhist_temple',
    ])
  ) {
    return { archetype: 'worship', color: '#e879f9', footprintRadius: 4 };
  }

  if (
    hasAny([
      'train_station',
      'subway_station',
      'transit_station',
      'bus_station',
      'light_rail_station',
      'airport',
      'ferry_terminal',
    ])
  ) {
    return { archetype: 'transit', color: '#38bdf8', footprintRadius: 4 };
  }

  if (
    hasAny([
      'stadium',
      'sports_complex',
      'arena',
      'athletic_field',
      'fitness_center',
      'swimming_pool',
    ])
  ) {
    return { archetype: 'arena', color: '#f97316', footprintRadius: 5 };
  }

  if (hasAny(['beach', 'marina', 'pier', 'harbor', 'port', 'water_park'])) {
    return { archetype: 'waterfront', color: '#06b6d4', footprintRadius: 4 };
  }

  if (
    hasAny([
      'museum',
      'art_gallery',
      'library',
      'university',
      'school',
      'city_hall',
      'courthouse',
      'embassy',
      'hospital',
      'performing_arts_theater',
      'opera_house',
      'cultural_center',
    ])
  ) {
    return { archetype: 'civic', color: '#60a5fa', footprintRadius: 4 };
  }

  return { archetype: 'shop', color: '#f472b6', footprintRadius: 3 };
}

export function inferGeoBiome(params: {
  lat: number;
  lng: number;
  centerElevationM: number;
  maxElevationM: number;
  isCoastal: boolean;
  placeTypes: string[];
}): BiomeType {
  const absLat = Math.abs(params.lat);
  const typeSet = new Set(params.placeTypes.map((t) => t.toLowerCase()));

  if (params.centerElevationM >= 1900 || params.maxElevationM >= 2500 || absLat >= 65) {
    return 'Snowy Peaks';
  }
  if (absLat >= 54 || params.centerElevationM >= 1100) {
    return 'Taiga';
  }
  // Arid subtropical belts (Sahara, Arabia, SW US, Outback, Central Asia) unless strongly forested/park
  const inAridBand =
    (absLat >= 15 && absLat <= 34 && params.lng >= -17 && params.lng <= 65) ||
    (absLat >= 22 && absLat <= 36 && params.lng >= -118 && params.lng <= -103) ||
    (params.lat <= -18 && params.lat >= -33 && params.lng >= 115 && params.lng <= 142);

  if (inAridBand && !typeSet.has('park') && !typeSet.has('forest') && params.centerElevationM < 1200) {
    return 'Desert';
  }
  if (params.isCoastal && params.centerElevationM <= 2.5 && absLat < 45) {
    return 'Plains';
  }
  if (typeSet.has('park') || typeSet.has('national_park') || typeSet.has('hiking_area')) {
    return absLat >= 48 ? 'Birch Forest' : 'Oak Forest';
  }
  return absLat >= 50 ? 'Birch Forest' : 'Plains';
}

/**
 * Extracts a cross-section elevation curve across the center West->East row
 * for rendering a compact real-terrain sparkline in the Google Maps preview UI.
 */
export function buildElevationProfileCurve(elevationGrid: number[], gridSize: number): number[] {
  if (gridSize < 2 || elevationGrid.length < gridSize * gridSize) return [];
  const midRow = Math.floor(gridSize / 2);
  const out: number[] = [];
  for (let gx = 0; gx < gridSize; gx++) {
    out.push(elevationGrid[midRow * gridSize + gx]);
  }
  return out;
}

export function sampleGeoElevationMeters(profile: GeoWorldProfile, wx: number, wz: number): number {
  const n = profile.gridSize;
  if (n < 2 || profile.elevationGrid.length < n * n) {
    return profile.centerElevationM;
  }
  const r = profile.radiusBlocks;
  const u = Math.max(0, Math.min(1, (wx + r) / (r * 2)));
  const v = Math.max(0, Math.min(1, (wz + r) / (r * 2)));
  const fx = u * (n - 1);
  const fz = v * (n - 1);
  const x0 = Math.min(n - 2, Math.floor(fx));
  const z0 = Math.min(n - 2, Math.floor(fz));
  const tx = fx - x0;
  const tz = fz - z0;

  const e00 = profile.elevationGrid[z0 * n + x0];
  const e10 = profile.elevationGrid[z0 * n + (x0 + 1)];
  const e01 = profile.elevationGrid[(z0 + 1) * n + x0];
  const e11 = profile.elevationGrid[(z0 + 1) * n + (x0 + 1)];

  const top = e00 + (e10 - e00) * tx;
  const bot = e01 + (e11 - e01) * tx;
  return top + (bot - top) * tz;
}

/**
 * Maps real-world meters above sea level to a Minecraft voxel surface Y (7..55),
 * preserving coastlines/ocean (elev <= 0.35m -> water), inland river troughs, hills, and peaks.
 */
export function computeGeoSurfaceHeight(profile: GeoWorldProfile, wx: number, wz: number): number {
  const elevM = sampleGeoElevationMeters(profile, wx, wz);

  // Real ocean, sea, or coastal canal below/at sea level -> actual Minecraft water!
  if (elevM <= 0.35) {
    const depth = Math.min(8, Math.max(1.4, Math.abs(elevM) * 0.25 + 1.6));
    return Math.max(GEO_MIN_TERRAIN_Y, Math.floor(GEO_SEA_LEVEL_BLOCK - depth));
  }

  // Optional inland river-valley water carving (e.g., Seine River trough below surrounding banks!)
  if (
    profile.carveRiverValley &&
    profile.riverWaterElevM !== null &&
    elevM <= profile.riverWaterElevM
  ) {
    const depth = Math.min(4, 1.5 + (profile.riverWaterElevM - elevM) * 0.9);
    return Math.max(GEO_MIN_TERRAIN_Y, Math.floor(GEO_SEA_LEVEL_BLOCK - depth));
  }

  const landFloor =
    profile.carveRiverValley && profile.riverWaterElevM !== null
      ? profile.riverWaterElevM
      : Math.max(0, profile.minElevationM);
  const landSpan = Math.max(1, profile.maxElevationM - landFloor);
  const boost = Math.max(0.7, Math.min(2.2, profile.reliefScale));

  let baseAmplitude: number;
  if (landSpan <= 12) {
    baseAmplitude = 5.5;
  } else if (landSpan <= 60) {
    baseAmplitude = 15;
  } else {
    baseAmplitude = 29;
  }

  const norm = Math.max(0, (elevM - landFloor) / Math.max(4, landSpan));
  let targetY = GEO_SEA_LEVEL_BLOCK + 2 + norm * baseAmplitude * boost;

  // Keep shoreline transition natural for coastal land barely above 0m
  if (profile.isCoastal && elevM < 3.5) {
    const coastT = Math.max(0, Math.min(1, (elevM - 0.35) / 3.15));
    targetY = GEO_SEA_LEVEL_BLOCK + 0.5 + coastT * (targetY - GEO_SEA_LEVEL_BLOCK - 0.5);
  }

  return Math.max(GEO_MIN_TERRAIN_Y, Math.min(GEO_MAX_TERRAIN_Y, Math.round(targetY)));
}

export function computeLiveGeoElevationM(
  profile: GeoWorldProfile,
  wx: number,
  wy: number,
  wz: number,
): number {
  const groundElevM = sampleGeoElevationMeters(profile, wx, wz);
  const groundY = computeGeoSurfaceHeight(profile, wx, wz);
  const verticalDeltaBlocks = wy - groundY - 1;
  return Math.round(groundElevM + verticalDeltaBlocks * 1.5);
}

/**
 * Rasterizes projected route points into a Set of "x,z" road cells with optional halfWidth
 * and returns evenly-spaced lamppost coordinates along the roadside.
 */
export function rasterizeRouteBlocks(
  routePoints: Array<{ x: number; z: number }>,
  halfWidth = 1,
): { roadSet: Set<string>; lampSet: Set<string> } {
  const roadSet = new Set<string>();
  const lampSet = new Set<string>();
  if (routePoints.length < 2) {
    return { roadSet, lampSet };
  }

  let stepCounter = 0;
  for (let i = 0; i < routePoints.length - 1; i++) {
    const a = routePoints[i];
    const b = routePoints[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const rx = Math.round(a.x + dx * t);
      const rz = Math.round(a.z + dz * t);
      for (let ox = -halfWidth; ox <= halfWidth; ox++) {
        for (let oz = -halfWidth; oz <= halfWidth; oz++) {
          roadSet.add(`${rx + ox},${rz + oz}`);
        }
      }
      if (stepCounter > 0 && stepCounter % 9 === 0) {
        const len = Math.max(1, Math.hypot(dx, dz));
        const perpX = Math.round((-dz / len) * (halfWidth + 1));
        const perpZ = Math.round((dx / len) * (halfWidth + 1));
        lampSet.add(`${rx + perpX},${rz + perpZ}`);
      }
      stepCounter++;
    }
  }
  return { roadSet, lampSet };
}

export function buildGeoWorldProfile(input: BuildGeoWorldProfileInput): GeoWorldProfile {
  const metersPerBlock = input.metersPerBlock ?? 5;
  const radiusBlocks = input.radiusBlocks ?? 56;
  const gridSize = input.gridSize ?? 13;
  const reliefScale = input.reliefScale ?? 1.0;
  const expectedSamples = gridSize * gridSize;

  let elevationGrid: number[];
  let hasRealElevation = false;

  if (
    Array.isArray(input.elevationSamples) &&
    input.elevationSamples.length === expectedSamples &&
    input.elevationSamples.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    elevationGrid = [...input.elevationSamples];
    hasRealElevation = true;
  } else {
    elevationGrid = new Array(expectedSamples).fill(18);
  }

  let minElevationM = Infinity;
  let maxElevationM = -Infinity;
  for (const e of elevationGrid) {
    if (e < minElevationM) minElevationM = e;
    if (e > maxElevationM) maxElevationM = e;
  }
  if (!Number.isFinite(minElevationM)) minElevationM = 18;
  if (!Number.isFinite(maxElevationM)) maxElevationM = 18;

  const centerIdx = Math.floor(gridSize / 2) * gridSize + Math.floor(gridSize / 2);
  const centerElevationM = elevationGrid[centerIdx] ?? 18;
  const isCoastal = minElevationM <= 0.5 && maxElevationM > 0.35;

  // Project and deduplicate nearby real-world places with safe spacing so buildings never overlap
  const rawPlaces = input.nearbyPlaces ?? [];
  const allTypes: string[] = [];
  const places: GeoWorldPlace[] = [];
  const seenNames = new Set<string>();
  let hasWaterfrontIndicator = false;

  for (let i = 0; i < rawPlaces.length; i++) {
    const raw = rawPlaces[i];
    if (!raw.name || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) continue;
    const normName = raw.name.trim().toLowerCase();
    if (!normName || seenNames.has(normName)) continue;

    const { archetype, color, footprintRadius } = classifyPlaceArchetype(raw.primaryType, raw.types);
    if (
      archetype === 'waterfront' ||
      raw.primaryType === 'ferry_terminal' ||
      normName.includes('river') ||
      normName.includes('сена') ||
      normName.includes('река') ||
      normName.includes('набереж') ||
      normName.includes('причал') ||
      normName.includes('vedettes') ||
      normName.includes('bateaux') ||
      normName.includes('port ')
    ) {
      hasWaterfrontIndicator = true;
    }

    const offset = latLngDeltaToBlockOffset(
      input.centerLat,
      input.centerLng,
      raw.lat,
      raw.lng,
      metersPerBlock,
    );
    const distBlocks = Math.hypot(offset.x, offset.z);
    if (distBlocks > radiusBlocks - 6) continue;

    let px = offset.x;
    let pz = offset.z;
    if (distBlocks < 12) {
      const angle = distBlocks > 0.1 ? Math.atan2(pz, px) : places.length * 1.1;
      px = Math.round(Math.cos(angle) * 15);
      pz = Math.round(Math.sin(angle) * 15);
    }

    const collides = places.some(
      (existing) => Math.hypot(existing.x - px, existing.z - pz) < existing.footprintRadius + footprintRadius + 3,
    );
    if (collides) continue;

    seenNames.add(normName);
    if (raw.primaryType) allTypes.push(raw.primaryType);
    if (Array.isArray(raw.types)) allTypes.push(...raw.types);

    places.push({
      id: raw.id || `geo-p-${i}`,
      name: raw.name.trim().slice(0, 28),
      lat: raw.lat,
      lng: raw.lng,
      x: px,
      z: pz,
      distanceMeters: Math.round(distBlocks * metersPerBlock),
      archetype,
      primaryType: raw.primaryType,
      rating: raw.rating,
      color,
      footprintRadius,
    });

    if (places.length >= 14) break;
  }

  // Detect inland river valley trough (e.g., Seine River 26m below 34m city banks!)
  const elevSpan = maxElevationM - minElevationM;
  const shouldCarveRiver =
    input.carveRiverValley ??
    (!isCoastal &&
      hasRealElevation &&
      hasWaterfrontIndicator &&
      minElevationM > 0.5 &&
      elevSpan >= 5 &&
      centerElevationM > minElevationM + 2.5);
  const riverWaterElevM = shouldCarveRiver
    ? minElevationM + Math.min(2.2, elevSpan * 0.16)
    : null;

  // Project optional Google Maps Route polyline points inside playable radius
  const routePoints: Array<{ x: number; z: number }> = [];
  if (Array.isArray(input.routeLatLngs) && input.routeLatLngs.length >= 2) {
    for (const pt of input.routeLatLngs) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      const off = latLngDeltaToBlockOffset(
        input.centerLat,
        input.centerLng,
        pt.lat,
        pt.lng,
        metersPerBlock,
      );
      if (Math.abs(off.x) <= radiusBlocks + 16 && Math.abs(off.z) <= radiusBlocks + 16) {
        const prev = routePoints[routePoints.length - 1];
        if (!prev || Math.hypot(prev.x - off.x, prev.z - off.z) >= 2) {
          routePoints.push(off);
        }
      }
    }
  }

  const baseBiome = inferGeoBiome({
    lat: input.centerLat,
    lng: input.centerLng,
    centerElevationM,
    maxElevationM,
    isCoastal,
    placeTypes: allTypes,
  });

  const isUrban = places.length >= 3;
  const urbanDensity: GeoUrbanDensity =
    places.length >= 7 ? 'metropolis' : places.length >= 3 ? 'town' : 'nature';
  const archStyle = inferGeoArchStyle({
    lat: input.centerLat,
    lng: input.centerLng,
    baseBiome,
    isCoastal,
    places,
  });

  return {
    seed: input.seed,
    placeName: input.placeName.trim().slice(0, 48) || 'Точка на карте',
    address: input.address,
    centerLat: input.centerLat,
    centerLng: input.centerLng,
    metersPerBlock,
    radiusBlocks,
    gridSize,
    reliefScale,
    carveRiverValley: shouldCarveRiver,
    riverWaterElevM,
    elevationGrid,
    hasRealElevation,
    minElevationM,
    maxElevationM,
    centerElevationM,
    baseBiome,
    archStyle,
    urbanDensity,
    isCoastal,
    isUrban,
    places,
    routePoints,
    routeSummary: input.routeSummary,
    environment: input.environment ?? null,
    syncEnvironment: input.syncEnvironment ?? true,
  };
}

export function inferGeoArchStyle(params: {
  lat: number;
  lng: number;
  baseBiome: BiomeType;
  isCoastal: boolean;
  places: GeoWorldPlace[];
}): GeoArchStyle {
  if (params.baseBiome === 'Desert') return 'desert';
  if (params.baseBiome === 'Snowy Peaks' || params.lat >= 57) return 'nordic';
  if (params.lng >= 95 && params.lng <= 152 && params.lat >= 10 && params.lat <= 50) {
    return 'asian';
  }
  const highRiseCount = params.places.filter((p) => p.archetype === 'skyscraper').length;
  if (highRiseCount >= 2 || (params.lng <= -60 && params.lat >= 24 && params.lat <= 50)) {
    return 'modern';
  }
  if (params.isCoastal && Math.abs(params.lat) < 46) return 'coastal';
  return 'european';
}

export function getGeoArchStyleLabelRu(style: GeoArchStyle): string {
  switch (style) {
    case 'european':
      return 'Европейский квартал';
    case 'asian':
      return 'Восточный квартал';
    case 'modern':
      return 'Мегаполис / Модерн';
    case 'desert':
      return 'Южный / Песчаник';
    case 'nordic':
      return 'Северный / Скандинавский';
    case 'coastal':
      return 'Прибрежный курорт';
  }
}

export function computeGeoPlaceApproachPoint(place: GeoWorldPlace): { x: number; z: number; yaw: number } {
  const dist = Math.max(1, place.footprintRadius + 3);
  const angleToOrigin = Math.atan2(-place.z, -place.x);
  const ax = Math.round(place.x + Math.cos(angleToOrigin) * dist);
  const az = Math.round(place.z + Math.sin(angleToOrigin) * dist);
  const yaw = Math.atan2(-(place.x - ax), -(place.z - az));
  return { x: ax, z: az, yaw };
}

export function computeGeoTrackingVector(
  playerX: number,
  playerZ: number,
  place: GeoWorldPlace,
  metersPerBlock: number,
): GeoTrackingVector {
  const dx = place.x + 0.5 - playerX;
  const dz = place.z + 0.5 - playerZ;
  const distanceBlocks = Math.hypot(dx, dz);
  const distanceMeters = Math.round(distanceBlocks * Math.max(0.5, metersPerBlock));
  // 0 deg = North (-Z), 90 deg = East (+X)
  const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  return {
    placeId: place.id,
    name: place.name,
    archetype: place.archetype,
    color: place.color,
    distanceMeters,
    distanceBlocks: Math.round(distanceBlocks),
    bearingDeg: Math.round(bearingDeg),
    x: place.x,
    z: place.z,
  };
}

export function findDiscoverableGeoPlace(
  places: GeoWorldPlace[],
  discoveredIds: Set<string>,
  playerX: number,
  playerZ: number,
  extraMargin = 4.5,
): GeoWorldPlace | null {
  for (const place of places) {
    if (discoveredIds.has(place.id)) continue;
    const dist = Math.hypot(place.x + 0.5 - playerX, place.z + 0.5 - playerZ);
    if (dist <= place.footprintRadius + extraMargin) {
      return place;
    }
  }
  return null;
}

export function buildGeoAerialTourStops(profile: GeoWorldProfile): GeoAerialTourStop[] {
  const stops: GeoAerialTourStop[] = [
    {
      x: 0,
      yOffset: 24,
      z: 22,
      lookX: 0,
      lookZ: -10,
      caption: `Панорама: ${profile.placeName}`,
    },
  ];
  const highlights = profile.places.slice(0, 5);
  for (let i = 0; i < highlights.length; i++) {
    const p = highlights[i];
    const angle = (i * 1.45 + 0.6) % (Math.PI * 2);
    const orbitR = Math.max(14, p.footprintRadius + 10);
    stops.push({
      x: Math.round(p.x + Math.cos(angle) * orbitR),
      yOffset: 17 + (i % 2) * 4,
      z: Math.round(p.z + Math.sin(angle) * orbitR),
      lookX: p.x,
      lookZ: p.z,
      caption: `${p.name} (${getGeoArchetypeLabelRu(p.archetype)})`,
    });
  }
  return stops;
}

export function resolveGeoInitialTimeAndWeather(profile: GeoWorldProfile): {
  timeOfDay: number;
  weather: WeatherType;
} {
  if (profile.syncEnvironment && profile.environment) {
    return {
      timeOfDay: profile.environment.minecraftTimeOfDay,
      weather: profile.environment.minecraftWeather,
    };
  }
  return { timeOfDay: 0.2, weather: 'clear' };
}

/**
 * Deterministic rich Paris / Eiffel Tower / Seine River demo profile so players can
 * explore an ultra-detailed 3D real-world neighborhood even without configuring a Maps API key.
 */
export function buildSyntheticGeoDemoProfile(): GeoWorldProfile {
  const gridSize = 13;
  const elevationSamples: number[] = [];
  for (let gz = 0; gz < gridSize; gz++) {
    for (let gx = 0; gx < gridSize; gx++) {
      // River Seine curving along the NW diagonal (gz + gx * 0.45 near 3.2)
      const riverBand = Math.abs(gz + gx * 0.42 - 3.6);
      if (riverBand < 1.05) {
        elevationSamples.push(25.2 + riverBand * 0.8);
      } else {
        // Gentle Trocadéro rise on NW bank & Champ de Mars promenade on SE bank
        const hillNW = gz < 3 && gx < 6 ? (3 - gz) * 4.5 + (6 - gx) * 1.2 : 0;
        const gentleSE = gz > 6 ? (gz - 6) * 1.1 : 0;
        elevationSamples.push(Math.round((33.5 + hillNW + gentleSE) * 10) / 10);
      }
    }
  }

  return buildGeoWorldProfile({
    seed: 'GEO-PARIS-DEMO',
    placeName: 'Эйфелева башня, Париж',
    address: 'Champ de Mars, 5 Av. Anatole France, Paris',
    centerLat: 48.8584,
    centerLng: 2.2945,
    metersPerBlock: 5,
    radiusBlocks: 56,
    gridSize,
    reliefScale: 1.25,
    carveRiverValley: true,
    elevationSamples,
    nearbyPlaces: [
      { id: 'paris-eiffel', name: 'Эйфелева башня', lat: 48.8584, lng: 2.2955, primaryType: 'tourist_attraction', rating: 4.8 },
      { id: 'paris-vedettes', name: 'Причал Сены', lat: 48.8594, lng: 2.2931, primaryType: 'ferry_terminal', rating: 4.5 },
      { id: 'paris-branly', name: 'Музей на Бранли', lat: 48.8595, lng: 2.2956, primaryType: 'museum', rating: 4.6 },
      { id: 'paris-champs', name: 'Марсово поле', lat: 48.8574, lng: 2.2959, primaryType: 'park', rating: 4.7 },
      { id: 'paris-hotel', name: 'Отель Пульман', lat: 48.8575, lng: 2.2933, primaryType: 'hotel', rating: 4.5 },
      { id: 'paris-metro', name: 'Метро Бир-Хакейм', lat: 48.8582, lng: 2.2922, primaryType: 'subway_station', rating: 4.4 },
      { id: 'paris-chapel', name: 'Собор Сен-Пьер', lat: 48.8587, lng: 2.2970, primaryType: 'church', rating: 4.6 },
      { id: 'paris-cafe', name: 'Кафе Густав', lat: 48.8569, lng: 2.2946, primaryType: 'cafe', rating: 4.4 },
    ],
    routeLatLngs: [
      { lat: 48.8582, lng: 2.2925 },
      { lat: 48.8579, lng: 2.2936 },
      { lat: 48.8584, lng: 2.2945 },
      { lat: 48.8587, lng: 2.2954 },
      { lat: 48.8593, lng: 2.2958 },
    ],
    routeSummary: 'Пеший бульвар · 950 м · 12 мин',
    environment: {
      source: 'solar-fallback',
      temperatureC: 19,
      conditionType: 'CLEAR',
      conditionText: 'Ясно · Золотой час',
      isDaytime: true,
      localHour: 10.5,
      localTimeLabel: '10:30',
      timeZoneId: 'Europe/Paris',
      minecraftWeather: 'clear',
      minecraftTimeOfDay: 0.19,
    },
    syncEnvironment: true,
  });
}
