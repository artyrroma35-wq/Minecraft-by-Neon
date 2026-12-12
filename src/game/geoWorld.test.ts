import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blockOffsetToLatLng,
  buildElevationProfileCurve,
  buildElevationSampleCoords,
  buildGeoWorldProfile,
  classifyPlaceArchetype,
  computeGeoSurfaceHeight,
  computeLiveGeoElevationM,
  estimateSolarLocalHour,
  GEO_SEA_LEVEL_BLOCK,
  getGeoArchetypeHeight,
  inferGeoBiome,
  latLngDeltaToBlockOffset,
  localHourToMinecraftTimeOfDay,
  mapGoogleWeatherToMinecraft,
  rasterizeRouteBlocks,
  sampleGeoElevationMeters,
} from './geoWorld';

test('latLngDeltaToBlockOffset and blockOffsetToLatLng project compass directions accurately', () => {
  const northOffset = latLngDeltaToBlockOffset(48.8584, 2.2945, 48.8594, 2.2945, 4);
  assert.equal(northOffset.x, 0);
  assert.ok(northOffset.z < -20, 'North should map to negative Z');

  const eastOffset = latLngDeltaToBlockOffset(48.8584, 2.2945, 48.8584, 2.2965, 4);
  assert.ok(eastOffset.x > 25, 'East should map to positive X');
  assert.equal(eastOffset.z, 0);

  const back = blockOffsetToLatLng(48.8584, 2.2945, 25, -30, 4);
  const reprojected = latLngDeltaToBlockOffset(48.8584, 2.2945, back.lat, back.lng, 4);
  assert.equal(reprojected.x, 25);
  assert.equal(reprojected.z, -30);
});

test('buildElevationSampleCoords generates full N x N grid covering west-to-east and north-to-south', () => {
  const coords = buildElevationSampleCoords(40.7128, -74.006, 13, 56, 5);
  assert.equal(coords.length, 169);
  assert.ok(coords[0].lat > coords[168].lat);
  assert.ok(coords[0].lng < coords[168].lng);
});

test('computeGeoSurfaceHeight carves ocean water, inland river valleys, and relief exaggeration', () => {
  const gridSize = 3;
  const samples = [
    -10, 15, 400,
    -10, 15, 400,
    -10, 15, 400,
  ];
  const profile = buildGeoWorldProfile({
    seed: 'GEO-TEST',
    placeName: 'Coast Mountain',
    centerLat: 45,
    centerLng: 7,
    gridSize,
    radiusBlocks: 40,
    elevationSamples: samples,
  });

  assert.equal(profile.isCoastal, true);
  assert.equal(profile.hasRealElevation, true);

  const waterY = computeGeoSurfaceHeight(profile, -40, 0);
  const peakY = computeGeoSurfaceHeight(profile, 40, 0);
  assert.ok(waterY < GEO_SEA_LEVEL_BLOCK, `Underwater should be below sea level, got ${waterY}`);
  assert.ok(peakY >= GEO_SEA_LEVEL_BLOCK + 25, `Mountain peak should rise dramatically, got ${peakY}`);

  const midElev = sampleGeoElevationMeters(profile, 20, 0);
  assert.ok(midElev > 150 && midElev < 260);

  // Inland river valley auto-carving (e.g. Seine River 26m below 36m banks with ferry POI)
  const riverSamples = [
    26, 35, 37,
    26, 35, 37,
    26, 35, 37,
  ];
  const riverProfile = buildGeoWorldProfile({
    seed: 'GEO-SEINE',
    placeName: 'Paris River',
    centerLat: 48.8584,
    centerLng: 2.2945,
    gridSize: 3,
    radiusBlocks: 40,
    elevationSamples: riverSamples,
    nearbyPlaces: [
      { name: 'Vedettes de Paris', lat: 48.8584, lng: 2.292, primaryType: 'ferry_terminal' },
    ],
  });
  assert.equal(riverProfile.carveRiverValley, true);
  assert.ok(computeGeoSurfaceHeight(riverProfile, -40, 0) < GEO_SEA_LEVEL_BLOCK);
  assert.ok(computeGeoSurfaceHeight(riverProfile, 40, 0) > GEO_SEA_LEVEL_BLOCK);
});

test('classifyPlaceArchetype includes skyscraper and deduplicates overlapping/duplicate names', () => {
  assert.equal(classifyPlaceArchetype('tourist_attraction').archetype, 'landmark');
  assert.equal(classifyPlaceArchetype('hotel').archetype, 'skyscraper');
  assert.equal(classifyPlaceArchetype('park').archetype, 'park');
  assert.equal(classifyPlaceArchetype('subway_station').archetype, 'transit');
  assert.equal(classifyPlaceArchetype('church').archetype, 'worship');
  assert.equal(classifyPlaceArchetype('museum').archetype, 'civic');
  assert.equal(classifyPlaceArchetype('stadium').archetype, 'arena');
  assert.equal(classifyPlaceArchetype('beach').archetype, 'waterfront');
  assert.equal(classifyPlaceArchetype('cafe').archetype, 'shop');
  assert.ok(getGeoArchetypeHeight('skyscraper') >= 14);

  const profile = buildGeoWorldProfile({
    seed: 'GEO-CITY',
    placeName: 'City Center',
    centerLat: 48.8584,
    centerLng: 2.2945,
    metersPerBlock: 4,
    radiusBlocks: 56,
    nearbyPlaces: [
      { name: 'Tower', lat: 48.8584, lng: 2.2945, primaryType: 'tourist_attraction' },
      // Same name elsewhere should be deduplicated
      { name: 'tower', lat: 48.8595, lng: 2.296, primaryType: 'bus_station' },
      { name: 'Grand Hotel', lat: 48.8593, lng: 2.2945, primaryType: 'hotel' },
      { name: 'Metro East', lat: 48.8584, lng: 2.2962, primaryType: 'subway_station' },
    ],
  });

  assert.equal(profile.places.length, 3);
  assert.ok(profile.places.some((p) => p.archetype === 'landmark'));
  assert.ok(profile.places.some((p) => p.archetype === 'skyscraper'));
  assert.ok(profile.places.some((p) => p.archetype === 'transit'));
  assert.equal(profile.isUrban, true);
});

test('weather, local time, sparkline, and biome helpers convert real environment data accurately', () => {
  assert.equal(mapGoogleWeatherToMinecraft('HEAVY_RAIN', 12), 'rain');
  assert.equal(mapGoogleWeatherToMinecraft('LIGHT_RAIN', -2), 'snow');
  assert.equal(mapGoogleWeatherToMinecraft('SNOW_SHOWERS', -5), 'snow');
  assert.equal(mapGoogleWeatherToMinecraft('CLEAR', 22), 'clear');

  assert.ok(Math.abs(localHourToMinecraftTimeOfDay(6) - 0) < 0.001);
  assert.ok(Math.abs(localHourToMinecraftTimeOfDay(12) - 0.25) < 0.001);
  assert.ok(Math.abs(localHourToMinecraftTimeOfDay(18) - 0.5) < 0.001);
  assert.ok(Math.abs(localHourToMinecraftTimeOfDay(0) - 0.75) < 0.001);

  const noonUtc = new Date('2026-06-01T12:00:00Z');
  assert.ok(Math.abs(estimateSolarLocalHour(0, noonUtc) - 12) < 0.01);
  assert.ok(Math.abs(estimateSolarLocalHour(90, noonUtc) - 18) < 0.01);

  const curve = buildElevationProfileCurve([10, 20, 30, 40, 50, 60, 70, 80, 90], 3);
  assert.deepEqual(curve, [40, 50, 60]);

  assert.equal(
    inferGeoBiome({
      lat: 27.9881,
      lng: 86.925,
      centerElevationM: 5200,
      maxElevationM: 8848,
      isCoastal: false,
      placeTypes: [],
    }),
    'Snowy Peaks',
  );
  assert.equal(
    inferGeoBiome({
      lat: 25.2048,
      lng: 55.2708,
      centerElevationM: 12,
      maxElevationM: 25,
      isCoastal: false,
      placeTypes: ['cafe'],
    }),
    'Desert',
  );
});

test('rasterizeRouteBlocks and computeLiveGeoElevationM produce road cells and live altitude', () => {
  const { roadSet, lampSet } = rasterizeRouteBlocks(
    [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
    ],
    1,
  );
  assert.ok(roadSet.has('10,0'));
  assert.ok(roadSet.has('10,1'));
  assert.ok(lampSet.size >= 1);

  const profile = buildGeoWorldProfile({
    seed: 'GEO-ELEV',
    placeName: 'Alps',
    centerLat: 46,
    centerLng: 8,
    gridSize: 3,
    elevationSamples: [1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500],
  });
  const groundY = computeGeoSurfaceHeight(profile, 0, 0);
  assert.equal(computeLiveGeoElevationM(profile, 0, groundY + 1, 0), 1500);
  assert.equal(computeLiveGeoElevationM(profile, 0, groundY + 11, 0), 1515);
});

test('synthetic demo city, regional arch styles, discovery, tracking, and aerial tour work deterministically', async () => {
  const mod = await import('./geoWorld');
  const paris = mod.buildSyntheticGeoDemoProfile();
  assert.equal(paris.archStyle, 'european');
  assert.equal(paris.urbanDensity, 'metropolis');
  assert.equal(paris.carveRiverValley, true);
  assert.ok(paris.places.length >= 6);

  const first = paris.places[0];
  const vec = mod.computeGeoTrackingVector(0, 0, first, paris.metersPerBlock);
  assert.equal(vec.placeId, first.id);
  assert.ok(vec.bearingDeg >= 0 && vec.bearingDeg < 360);

  const discovered = new Set<string>();
  const near = mod.findDiscoverableGeoPlace(paris.places, discovered, first.x, first.z);
  assert.equal(near?.id, first.id);
  discovered.add(first.id);
  assert.equal(mod.findDiscoverableGeoPlace(paris.places, discovered, first.x, first.z), null);

  const stops = mod.buildGeoAerialTourStops(paris);
  assert.ok(stops.length >= 4);

  assert.equal(
    mod.inferGeoArchStyle({ lat: 35.68, lng: 139.76, baseBiome: 'Plains', isCoastal: true, places: [] }),
    'asian',
  );
  assert.equal(
    mod.inferGeoArchStyle({ lat: 59.91, lng: 10.75, baseBiome: 'Taiga', isCoastal: true, places: [] }),
    'nordic',
  );
});
