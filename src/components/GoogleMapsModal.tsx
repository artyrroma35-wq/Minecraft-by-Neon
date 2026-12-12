import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import type { GameMode } from '../engine/MinecraftEngine';
import {
  buildElevationProfileCurve,
  buildElevationSampleCoords,
  buildGeoWorldProfile,
  buildSyntheticGeoDemoProfile,
  estimateSolarLocalHour,
  getGeoArchetypeLabelRu,
  localHourToMinecraftTimeOfDay,
  mapGoogleWeatherToMinecraft,
  type GeoEnvironmentSnapshot,
  type GeoWorldProfile,
  type RawGeoPlaceInput,
} from '../game/geoWorld';
import { tBiome } from '../game/i18n';
import {
  coordsToMinecraftSeed,
  formatDistanceMeters,
  formatDurationSeconds,
  formatLatLngRu,
  isMapsQuotaError,
  parseRouteDurationSeconds,
  sanitizeMapsWaypointName,
  type LatLngPoint,
} from '../services/googleMapsHelpers';
import { sanitizeExternalUrl } from '../utils/safeUrl';

const BUILD_TIME_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

type MapViewType = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
type RouteTravelMode = 'DRIVE' | 'WALK' | 'BICYCLE';
type GeoScalePreset = 'block' | 'district' | 'landscape';

const GEO_RADIUS_BLOCKS = 56;
const GEO_GRID_SIZE = 13;

function getMetersPerBlockForPreset(preset: GeoScalePreset): number {
  if (preset === 'block') return 3;
  if (preset === 'landscape') return 16;
  return 5;
}

interface SelectedMapPoint {
  lat: number;
  lng: number;
  title: string;
  address?: string;
  rating?: number;
  googleMapsURI?: string;
}

interface ComputedRouteSummary {
  distanceText: string;
  durationText: string;
  mode: RouteTravelMode;
  pathPoints: LatLngPoint[];
}

interface GeoScanCache {
  lat: number;
  lng: number;
  scalePreset: GeoScalePreset;
  elevationSamples: number[] | null;
  nearbyPlaces: RawGeoPlaceInput[];
  environment: GeoEnvironmentSnapshot;
}

interface GoogleMapsModalProps {
  currentSeed: string;
  currentMode?: GameMode;
  isPlayingWorld: boolean;
  onBuildGeoWorld: (profile: GeoWorldProfile, mode?: GameMode) => void;
  onStartGeoDemo?: () => void;
  onAddWaypointFromMap?: (name: string, color?: string) => void;
  onBackToIntegrations?: () => void;
  onClose: () => void;
}

function dispatchQuotaExceeded(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function formatHourLabel(hour: number): string {
  const norm = ((hour % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.floor((norm - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function buildFallbackEnvironment(lng: number): GeoEnvironmentSnapshot {
  const localHour = estimateSolarLocalHour(lng);
  return {
    source: 'solar-fallback',
    temperatureC: null,
    conditionType: 'CLEAR',
    conditionText: null,
    isDaytime: localHour >= 6 && localHour < 19.5,
    localHour,
    localTimeLabel: formatHourLabel(localHour),
    timeZoneId: null,
    minecraftWeather: 'clear',
    minecraftTimeOfDay: localHourToMinecraftTimeOfDay(localHour),
  };
}

function ElevationSparkline({
  curve,
  minM,
  maxM,
  riverElevM,
  isCoastal,
}: {
  curve: number[];
  minM: number;
  maxM: number;
  riverElevM: number | null;
  isCoastal: boolean;
}) {
  if (curve.length < 2) return null;
  const width = 240;
  const height = 40;
  const span = Math.max(2, maxM - minM);
  const pts = curve.map((val, idx) => {
    const x = (idx / (curve.length - 1)) * width;
    const norm = Math.max(0, Math.min(1, (val - minM) / span));
    const y = height - 4 - norm * (height - 10);
    return { x, y };
  });
  const polylinePoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPoints = `0,${height} ${polylinePoints} ${width},${height}`;

  let waterLineY: number | null = null;
  if (isCoastal && minM <= 0.5) {
    const norm = Math.max(0, Math.min(1, (0.35 - minM) / span));
    waterLineY = height - 4 - norm * (height - 10);
  } else if (riverElevM !== null) {
    const norm = Math.max(0, Math.min(1, (riverElevM - minM) / span));
    waterLineY = height - 4 - norm * (height - 10);
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-10 bg-[#0b111b] border border-[#22c55e]/30"
      role="img"
      aria-label={`Профиль рельефа от ${Math.round(minM)} до ${Math.round(maxM)} метров`}
      data-testid="gmaps-elevation-sparkline"
    >
      <defs>
        <linearGradient id="geoElevFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4ade80" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#166534" stopOpacity="0.08" />
        </linearGradient>
      </defs>
      {waterLineY !== null && (
        <line
          x1="0"
          y1={waterLineY}
          x2={width}
          y2={waterLineY}
          stroke="#38bdf8"
          strokeWidth="1"
          strokeDasharray="3 2"
          opacity="0.85"
        />
      )}
      <polygon points={areaPoints} fill="url(#geoElevFill)" />
      <polyline
        points={polylinePoints}
        fill="none"
        stroke="#4ade80"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SelectedPointMarker({
  point,
  infoOpen,
  buildingWorld,
  onToggleInfo,
  onCloseInfo,
  onBuildRealWorld,
  onAddWaypoint,
  isPlayingWorld,
}: {
  point: SelectedMapPoint;
  infoOpen: boolean;
  buildingWorld: boolean;
  onToggleInfo: () => void;
  onCloseInfo: () => void;
  onBuildRealWorld: () => void;
  onAddWaypoint?: (name: string) => void;
  isPlayingWorld: boolean;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: point.lat, lng: point.lng }}
        title={point.title}
        onClick={onToggleInfo}
      >
        <Pin background="#22c55e" borderColor="#14532d" glyphColor="#ffffff" scale={1.15} />
      </AdvancedMarker>
      {infoOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onCloseInfo}>
          <div className="text-[#0f172a] text-xs space-y-1.5 p-0.5">
            <div className="font-bold text-sm leading-tight">{point.title}</div>
            {point.address && <div className="text-[11px] text-[#334155]">{point.address}</div>}
            <div className="text-[11px] font-mono text-[#475569]">
              {formatLatLngRu(point.lat, point.lng)}
            </div>
            {typeof point.rating === 'number' && (
              <div className="text-[11px] text-[#b45309] font-medium">
                Рейтинг Google: {point.rating.toFixed(1)} / 5
              </div>
            )}
            <div className="text-[10px] text-[#166534] bg-[#dcfce7] px-1.5 py-1 leading-snug">
              Рельеф 13×13, реальные здания с 3D-табличками и живая погода места
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                disabled={buildingWorld}
                onClick={onBuildRealWorld}
                className="bg-[#16a34a] hover:bg-[#15803d] disabled:opacity-60 text-white text-[11px] font-semibold px-2 py-1 cursor-pointer"
              >
                {buildingWorld ? 'Строим...' : 'Построить 3D-мир'}
              </button>
              {isPlayingWorld && onAddWaypoint && (
                <button
                  type="button"
                  onClick={() =>
                    onAddWaypoint(sanitizeMapsWaypointName(point.title, point.lat, point.lng))
                  }
                  className="bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[11px] font-semibold px-2 py-1 cursor-pointer"
                >
                  В метки
                </button>
              )}
              {(() => {
                const safeMapsUri = sanitizeExternalUrl(point.googleMapsURI, ['google.com', 'goo.gl']);
                return safeMapsUri ? (
                  <a
                    href={safeMapsUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-[#1d4ed8] underline self-center"
                  >
                    Открыть в Maps
                  </a>
                ) : null;
              })()}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function GoogleMapsInteractiveContent({
  currentSeed,
  currentMode = 'creative',
  isPlayingWorld,
  onBuildGeoWorld,
  onAddWaypointFromMap,
}: {
  currentSeed: string;
  currentMode?: GameMode;
  isPlayingWorld: boolean;
  onBuildGeoWorld: (profile: GeoWorldProfile, mode?: GameMode) => void;
  onAddWaypointFromMap?: (name: string, color?: string) => void;
}) {
  const map = useMap();
  const isLoaded = useApiIsLoaded();
  const loadingStatus = useApiLoadingStatus();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const elevationLib = useMapsLibrary('elevation');

  const [mapTypeId, setMapTypeId] = useState<MapViewType>('roadmap');
  const [scalePreset, setScalePreset] = useState<GeoScalePreset>('district');
  const [reliefBoost, setReliefBoost] = useState<boolean>(true);
  const [targetMode, setTargetMode] = useState<GameMode>(currentMode === 'survival' ? 'creative' : currentMode);
  const [syncEnvironment, setSyncEnvironment] = useState<boolean>(true);

  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState<SelectedMapPoint | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [buildingWorld, setBuildingWorld] = useState(false);
  const [scanCache, setScanCache] = useState<GeoScanCache | null>(null);
  const [disabledPlaceIds, setDisabledPlaceIds] = useState<Set<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  // Route planner state using modern Routes API (Route.computeRoutes)
  const [routeOrigin, setRouteOrigin] = useState<SelectedMapPoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<SelectedMapPoint | null>(null);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('DRIVE');
  const [computingRoute, setComputingRoute] = useState(false);
  const [routeSummary, setRouteSummary] = useState<ComputedRouteSummary | null>(null);
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const scanCircleRef = useRef<google.maps.Circle | null>(null);

  // Autocomplete session token lifecycle (created per session, reset after fetchFields)
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const suppressAutocompleteRef = useRef<boolean>(false);

  const metersPerBlock = getMetersPerBlockForPreset(scalePreset);
  const scanFootprintMeters = GEO_RADIUS_BLOCKS * metersPerBlock;

  const clearRoutePolylines = useCallback(() => {
    for (const line of polylinesRef.current) {
      line.setMap(null);
    }
    polylinesRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearRoutePolylines();
      if (scanCircleRef.current) {
        scanCircleRef.current.setMap(null);
        scanCircleRef.current = null;
      }
    };
  }, [clearRoutePolylines]);

  // Render live translucent green scan-zone footprint Circle around selectedPoint
  useEffect(() => {
    if (!map || !selectedPoint || typeof google === 'undefined' || !google.maps?.Circle) {
      if (scanCircleRef.current) {
        scanCircleRef.current.setMap(null);
        scanCircleRef.current = null;
      }
      return;
    }

    if (!scanCircleRef.current) {
      scanCircleRef.current = new google.maps.Circle({
        map,
        center: { lat: selectedPoint.lat, lng: selectedPoint.lng },
        radius: scanFootprintMeters,
        fillColor: '#22c55e',
        fillOpacity: 0.14,
        strokeColor: '#4ade80',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        clickable: false,
      });
    } else {
      scanCircleRef.current.setMap(map);
      scanCircleRef.current.setCenter({ lat: selectedPoint.lat, lng: selectedPoint.lng });
      scanCircleRef.current.setRadius(scanFootprintMeters);
    }
  }, [map, scanFootprintMeters, selectedPoint]);

  const activeScanMatchesSelection = Boolean(
    selectedPoint &&
      scanCache &&
      Math.abs(scanCache.lat - selectedPoint.lat) < 1e-6 &&
      Math.abs(scanCache.lng - selectedPoint.lng) < 1e-6 &&
      scanCache.scalePreset === scalePreset,
  );

  // Compute full candidate profile (all discovered places) for preview checklist & mini-pins
  const previewCandidateProfile = useMemo<GeoWorldProfile | null>(() => {
    if (!selectedPoint || !scanCache || !activeScanMatchesSelection) return null;
    return buildGeoWorldProfile({
      seed: coordsToMinecraftSeed(selectedPoint.lat, selectedPoint.lng, selectedPoint.title),
      placeName: selectedPoint.title,
      address: selectedPoint.address,
      centerLat: selectedPoint.lat,
      centerLng: selectedPoint.lng,
      metersPerBlock,
      radiusBlocks: GEO_RADIUS_BLOCKS,
      gridSize: GEO_GRID_SIZE,
      reliefScale: reliefBoost ? 1.7 : 1.0,
      elevationSamples: scanCache.elevationSamples,
      nearbyPlaces: scanCache.nearbyPlaces,
      routeLatLngs: routeSummary?.pathPoints,
      routeSummary: routeSummary
        ? `${routeSummary.distanceText}, ${routeSummary.durationText}`
        : undefined,
      environment: scanCache.environment,
      syncEnvironment,
    });
  }, [
    activeScanMatchesSelection,
    metersPerBlock,
    reliefBoost,
    routeSummary,
    scanCache,
    selectedPoint,
    syncEnvironment,
  ]);

  const previewSparklineCurve = useMemo(() => {
    if (!previewCandidateProfile) return [];
    return buildElevationProfileCurve(
      previewCandidateProfile.elevationGrid,
      previewCandidateProfile.gridSize,
    );
  }, [previewCandidateProfile]);

  // Debounced Places Autocomplete (New) using AutocompleteSuggestion + sessionToken
  useEffect(() => {
    if (!placesLib) return;
    if (suppressAutocompleteRef.current) {
      suppressAutocompleteRef.current = false;
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const trimmed = searchInput.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setSearching(true);
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const response = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          language: 'ru',
        });
        if (!cancelled) {
          setSuggestions(response.suggestions ?? []);
        }
      } catch (err) {
        if (isMapsQuotaError(err)) {
          dispatchQuotaExceeded();
        }
        if (!cancelled) {
          setSuggestions([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, searchInput]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!suggestion.placePrediction) return;
      setErrorMessage(null);
      setStatusMessage(null);
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport', 'rating', 'googleMapsURI'],
        });
        sessionTokenRef.current = null;
        setSuggestions([]);

        const loc = place.location;
        if (!loc) {
          setErrorMessage('У выбранного места не найдены координаты.');
          return;
        }
        const lat = loc.lat();
        const lng = loc.lng();
        const title = place.displayName || suggestion.placePrediction.text?.text || 'Выбранное место';

        suppressAutocompleteRef.current = true;
        setSearchInput(title);
        setScanCache(null);
        setDisabledPlaceIds(new Set());
        setSelectedPoint({
          lat,
          lng,
          title,
          address: place.formattedAddress || undefined,
          rating: typeof place.rating === 'number' ? place.rating : undefined,
          googleMapsURI: place.googleMapsURI || undefined,
        });
        setInfoOpen(true);

        if (map) {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo({ lat, lng });
            map.setZoom(15);
          }
        }
      } catch (err) {
        if (isMapsQuotaError(err)) {
          dispatchQuotaExceeded();
          setErrorMessage('Достигнут лимит запросов Google Maps Platform.');
        } else {
          setErrorMessage('Не удалось загрузить детали выбранного места.');
        }
      }
    },
    [map],
  );

  const handleMapClick = useCallback((ev: MapMouseEvent) => {
    const latLng = ev.detail.latLng;
    if (!latLng) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setScanCache(null);
    setDisabledPlaceIds(new Set());
    setSelectedPoint({
      lat: latLng.lat,
      lng: latLng.lng,
      title: 'Точка на карте',
    });
    setInfoOpen(true);
  }, []);

  const handleLocateMe = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMessage('Геолокация не поддерживается этим браузером.');
      return;
    }
    setLocating(true);
    setErrorMessage(null);
    setStatusMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setScanCache(null);
        setDisabledPlaceIds(new Set());
        setSelectedPoint({
          lat,
          lng,
          title: 'Моё местоположение',
        });
        setInfoOpen(true);
        if (map) {
          map.panTo({ lat, lng });
          map.setZoom(15);
        }
        setLocating(false);
      },
      () => {
        setErrorMessage('Доступ к геолокации отклонён или недоступен.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }, [map]);

  const handleComputeRoute = useCallback(async () => {
    if (!routesLib || !map || !routeOrigin || !routeDestination) return;
    setComputingRoute(true);
    setErrorMessage(null);
    setStatusMessage(null);
    clearRoutePolylines();
    setRouteSummary(null);

    try {
      const origin: LatLngPoint = { lat: routeOrigin.lat, lng: routeOrigin.lng };
      const destination: LatLngPoint = { lat: routeDestination.lat, lng: routeDestination.lng };
      const routeApi = routesLib as unknown as {
        Route: {
          computeRoutes: (req: Record<string, unknown>) => Promise<{
            routes?: Array<{
              distanceMeters?: number;
              durationMillis?: number;
              duration?: unknown;
              path?: google.maps.LatLng[];
              viewport?: google.maps.LatLngBounds;
              createPolylines?: (options?: Record<string, unknown>) => google.maps.Polyline[];
            }>;
          }>;
        };
      };

      const response = await routeApi.Route.computeRoutes({
        origin,
        destination,
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });

      const firstRoute = response?.routes?.[0];
      if (!firstRoute) {
        setErrorMessage('Маршрут между выбранными точками не найден.');
        return;
      }

      if (typeof firstRoute.createPolylines === 'function') {
        const lines = firstRoute.createPolylines({
          polylineOptions: {
            strokeColor: '#22c55e',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          },
        });
        for (const line of lines) {
          line.setMap(map);
        }
        polylinesRef.current = lines;
      }

      if (firstRoute.viewport) {
        map.fitBounds(firstRoute.viewport);
      }

      const pathPoints: LatLngPoint[] = Array.isArray(firstRoute.path)
        ? firstRoute.path.map((pt) => ({ lat: pt.lat(), lng: pt.lng() }))
        : [origin, destination];

      const durationSec =
        typeof firstRoute.durationMillis === 'number'
          ? firstRoute.durationMillis / 1000
          : parseRouteDurationSeconds(firstRoute.duration);

      setRouteSummary({
        distanceText: formatDistanceMeters(firstRoute.distanceMeters),
        durationText: formatDurationSeconds(durationSec),
        mode: travelMode,
        pathPoints,
      });
    } catch (err) {
      if (isMapsQuotaError(err)) {
        dispatchQuotaExceeded();
        setErrorMessage('Достигнут лимит запросов Google Maps Platform.');
      } else {
        setErrorMessage('Не удалось построить маршрут между выбранными точками.');
      }
    } finally {
      setComputingRoute(false);
    }
  }, [clearRoutePolylines, map, routeDestination, routeOrigin, routesLib, travelMode]);

  /**
   * Scans real-world 13x13 Elevation grid, Places API (New) nearby landmarks/buildings,
   * and real-time Weather & local solar time from /api/maps/environment.
   */
  const scanTargetLocation = useCallback(
    async (target: SelectedMapPoint, preset: GeoScalePreset): Promise<GeoScanCache> => {
      const mPerBlock = getMetersPerBlockForPreset(preset);
      const sampleCoords = buildElevationSampleCoords(
        target.lat,
        target.lng,
        GEO_GRID_SIZE,
        GEO_RADIUS_BLOCKS,
        mPerBlock,
      );

      // 1. High-resolution 13x13 real-world Elevation grid (169 samples in 1 batch call)
      const fetchElevation = async (): Promise<number[] | null> => {
        if (!elevationLib?.ElevationService) return null;
        try {
          const elevator = new elevationLib.ElevationService();
          const res = await elevator.getElevationForLocations({ locations: sampleCoords });
          if (res?.results && res.results.length === sampleCoords.length) {
            return res.results.map((r) => r.elevation);
          }
          return null;
        } catch (err) {
          if (isMapsQuotaError(err)) {
            dispatchQuotaExceeded();
          }
          return null;
        }
      };

      // 2. Real nearby buildings & landmarks via Places API (New)
      const fetchNearbyPlaces = async (): Promise<RawGeoPlaceInput[]> => {
        if (!placesLib?.Place || typeof placesLib.Place.searchNearby !== 'function') return [];
        try {
          const scanRadiusMeters = Math.min(2000, Math.max(160, GEO_RADIUS_BLOCKS * mPerBlock));
          const res = await placesLib.Place.searchNearby({
            fields: ['displayName', 'location', 'primaryType', 'types', 'rating'],
            locationRestriction: {
              center: { lat: target.lat, lng: target.lng },
              radius: scanRadiusMeters,
            },
            maxResultCount: 16,
            language: 'ru',
            internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
          });
          const places = res?.places ?? [];
          const out: RawGeoPlaceInput[] = [];
          for (let idx = 0; idx < places.length; idx++) {
            const p = places[idx];
            if (!p.location) continue;
            const name = p.displayName || '';
            if (!name) continue;
            out.push({
              id: `geo-p-${idx}`,
              name,
              lat: p.location.lat(),
              lng: p.location.lng(),
              primaryType: p.primaryType ?? undefined,
              types: Array.isArray(p.types) ? p.types : undefined,
              rating: typeof p.rating === 'number' ? p.rating : undefined,
            });
          }
          return out;
        } catch (err) {
          if (isMapsQuotaError(err)) {
            dispatchQuotaExceeded();
          }
          return [];
        }
      };

      // 3. Live Weather & Local Time via server-side Google Weather API proxy
      const fetchEnvironment = async (): Promise<GeoEnvironmentSnapshot> => {
        try {
          const resp = await fetch(
            `/api/maps/environment?lat=${encodeURIComponent(target.lat.toFixed(6))}&lng=${encodeURIComponent(target.lng.toFixed(6))}`,
          );
          if (resp.status === 429) {
            dispatchQuotaExceeded();
            return buildFallbackEnvironment(target.lng);
          }
          if (!resp.ok) {
            return buildFallbackEnvironment(target.lng);
          }
          const data = (await resp.json()) as {
            quotaExceeded?: boolean;
            source?: 'google-weather' | 'solar-fallback';
            temperatureC?: number | null;
            conditionType?: string;
            conditionText?: string | null;
            isDaytime?: boolean;
            localHour?: number;
            localTimeLabel?: string;
            timeZoneId?: string | null;
          };
          if (data.quotaExceeded) {
            dispatchQuotaExceeded();
            return buildFallbackEnvironment(target.lng);
          }
          const localHour =
            typeof data.localHour === 'number' && Number.isFinite(data.localHour)
              ? data.localHour
              : estimateSolarLocalHour(target.lng);
          const conditionType = data.conditionType || 'CLEAR';
          const tempC = typeof data.temperatureC === 'number' ? data.temperatureC : null;
          return {
            source: data.source === 'google-weather' ? 'google-weather' : 'solar-fallback',
            temperatureC: tempC,
            conditionType,
            conditionText: data.conditionText ?? null,
            isDaytime: typeof data.isDaytime === 'boolean' ? data.isDaytime : localHour >= 6 && localHour < 19.5,
            localHour,
            localTimeLabel: data.localTimeLabel || formatHourLabel(localHour),
            timeZoneId: data.timeZoneId ?? null,
            minecraftWeather: mapGoogleWeatherToMinecraft(conditionType, tempC),
            minecraftTimeOfDay: localHourToMinecraftTimeOfDay(localHour),
          };
        } catch {
          return buildFallbackEnvironment(target.lng);
        }
      };

      const [elevationSamples, nearbyPlaces, environment] = await Promise.all([
        fetchElevation(),
        fetchNearbyPlaces(),
        fetchEnvironment(),
      ]);

      return {
        lat: target.lat,
        lng: target.lng,
        scalePreset: preset,
        elevationSamples,
        nearbyPlaces,
        environment,
      };
    },
    [elevationLib, placesLib],
  );

  const handleScanPreview = useCallback(async () => {
    if (!selectedPoint || scanning || buildingWorld) return;
    setScanning(true);
    setErrorMessage(null);
    setStatusMessage('Сканируем рельеф 13×13, здания рядом и текущую погоду...');
    try {
      const scanned = await scanTargetLocation(selectedPoint, scalePreset);
      setScanCache(scanned);
      setDisabledPlaceIds(new Set());
      setInfoOpen(false);
      setStatusMessage(null);
    } catch (err) {
      if (isMapsQuotaError(err)) {
        dispatchQuotaExceeded();
        setErrorMessage('Достигнут лимит запросов Google Maps Platform.');
      } else {
        setErrorMessage('Не удалось просканировать местность.');
      }
      setStatusMessage(null);
    } finally {
      setScanning(false);
    }
  }, [buildingWorld, scalePreset, scanTargetLocation, scanning, selectedPoint]);

  const handleTogglePlaceId = useCallback((id: string) => {
    setDisabledPlaceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleBuildRealWorld = useCallback(
    async (anchorOverride?: SelectedMapPoint) => {
      const target = anchorOverride ?? selectedPoint;
      if (!target || buildingWorld || scanning) return;

      setBuildingWorld(true);
      setErrorMessage(null);

      try {
        let activeScan: GeoScanCache;
        const canReuseCache =
          !anchorOverride &&
          scanCache &&
          Math.abs(scanCache.lat - target.lat) < 1e-6 &&
          Math.abs(scanCache.lng - target.lng) < 1e-6 &&
          scanCache.scalePreset === scalePreset;

        if (canReuseCache) {
          activeScan = scanCache;
          setStatusMessage('Строим 3D-мир по отсканированным данным...');
        } else {
          setStatusMessage('Сканируем рельеф 13×13, здания рядом и погоду...');
          activeScan = await scanTargetLocation(target, scalePreset);
          if (!anchorOverride) {
            setScanCache(activeScan);
          }
        }

        const filteredPlaces = activeScan.nearbyPlaces.filter(
          (p, idx) => !disabledPlaceIds.has(p.id || `geo-p-${idx}`),
        );

        const seed = coordsToMinecraftSeed(target.lat, target.lng, target.title);
        const profile = buildGeoWorldProfile({
          seed,
          placeName: target.title,
          address: target.address,
          centerLat: target.lat,
          centerLng: target.lng,
          metersPerBlock: getMetersPerBlockForPreset(scalePreset),
          radiusBlocks: GEO_RADIUS_BLOCKS,
          gridSize: GEO_GRID_SIZE,
          reliefScale: reliefBoost ? 1.7 : 1.0,
          elevationSamples: activeScan.elevationSamples,
          nearbyPlaces: filteredPlaces,
          routeLatLngs: routeSummary?.pathPoints,
          routeSummary: routeSummary
            ? `${routeSummary.distanceText}, ${routeSummary.durationText}`
            : undefined,
          environment: activeScan.environment,
          syncEnvironment,
        });

        onBuildGeoWorld(profile, targetMode);
      } catch (err) {
        if (isMapsQuotaError(err)) {
          dispatchQuotaExceeded();
          setErrorMessage('Достигнут лимит запросов Google Maps Platform.');
        } else {
          setErrorMessage('Не удалось отсканировать местность для построения 3D-мира.');
        }
      } finally {
        setBuildingWorld(false);
        setStatusMessage(null);
      }
    },
    [
      buildingWorld,
      disabledPlaceIds,
      onBuildGeoWorld,
      reliefBoost,
      routeSummary,
      scalePreset,
      scanCache,
      scanTargetLocation,
      scanning,
      selectedPoint,
      syncEnvironment,
      targetMode,
    ],
  );

  const handleAddSelectedWaypoint = useCallback(
    (name: string) => {
      if (!onAddWaypointFromMap) return;
      onAddWaypointFromMap(name, '#22c55e');
      setStatusMessage(`Метка «${name}» добавлена в текущий мир Minecraft!`);
    },
    [onAddWaypointFromMap],
  );

  const enabledPlacesCount = previewCandidateProfile
    ? previewCandidateProfile.places.filter((p) => !disabledPlaceIds.has(p.id)).length
    : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Top Toolbar: Places Search (New) + Map Type + Geolocation */}
      <div className="flex flex-col md:flex-row gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Найдите город, гору, парк или улицу (Places API)..."
            aria-label="Поиск места на Google Картах"
            data-testid="gmaps-search-input"
            className="w-full bg-[#111318] border-2 border-white/20 focus:border-[#4ade80] px-3 py-2 text-xs text-white outline-none"
          />
          {searching && (
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-[#94a3b8]">
              Поиск...
            </span>
          )}
          {suggestions.length > 0 && (
            <ul
              className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#181c24] border-2 border-[#4ade80]/70 max-h-56 overflow-y-auto shadow-xl"
              role="listbox"
              aria-label="Подсказки мест Google"
            >
              {suggestions.map((suggestion, idx) => {
                const label = suggestion.placePrediction?.text?.text;
                if (!label) return null;
                return (
                  <li key={`${suggestion.placePrediction?.placeId ?? idx}`}>
                    <button
                      type="button"
                      onClick={() => void handleSelectSuggestion(suggestion)}
                      className="w-full text-left px-3 py-2 text-xs text-[#e2e8f0] hover:bg-[#1e293b] hover:text-white border-b border-white/10 last:border-b-0 cursor-pointer"
                    >
                      {label}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['roadmap', 'Карта'],
              ['satellite', 'Спутник'],
              ['hybrid', 'Гибрид'],
              ['terrain', 'Рельеф'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMapTypeId(id)}
              className={`${
                mapTypeId === id ? 'mc-btn-primary' : 'mc-btn'
              } px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            disabled={locating}
            onClick={handleLocateMe}
            data-testid="gmaps-locate-btn"
            className="mc-btn px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
          >
            {locating ? 'Поиск...' : 'Моё место'}
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="bg-[#7f1d1d]/80 border-2 border-[#ef4444] px-3 py-2 text-xs text-[#fecaca]">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div className="bg-[#14532d]/80 border-2 border-[#22c55e] px-3 py-2 text-xs text-[#dcfce7]">
          {statusMessage}
        </div>
      )}

      {/* Main Layout: Explicit-height Map (CF2) + Real-World 3D Geo Studio Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_335px] gap-3">
        <div
          className="relative w-full h-[380px] sm:h-[500px] bg-[#0f172a] border-2 border-black/80 overflow-hidden"
          data-testid="gmaps-canvas-container"
        >
          {loadingStatus === APILoadingStatus.FAILED ||
          loadingStatus === APILoadingStatus.AUTH_FAILURE ? (
            <div className="w-full h-full flex items-center justify-center p-5 text-center text-xs text-[#fecaca]">
              Не удалось загрузить Google Карты. Проверьте подключение к сети или настройки ключа API.
            </div>
          ) : (
            <>
              {!isLoaded && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0f172a]/85 text-xs text-[#cbd5e1]">
                  Загрузка Google Карт...
                </div>
              )}
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={{ lat: 25, lng: 15 }}
                defaultZoom={2}
                mapTypeId={mapTypeId}
                gestureHandling="greedy"
                onClick={handleMapClick}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                {selectedPoint && (
                  <SelectedPointMarker
                    point={selectedPoint}
                    infoOpen={infoOpen}
                    buildingWorld={buildingWorld}
                    onToggleInfo={() => setInfoOpen((v) => !v)}
                    onCloseInfo={() => setInfoOpen(false)}
                    onBuildRealWorld={() => void handleBuildRealWorld()}
                    onAddWaypoint={onAddWaypointFromMap ? handleAddSelectedWaypoint : undefined}
                    isPlayingWorld={isPlayingWorld}
                  />
                )}
                {/* Color-coded mini markers for discovered nearby real places inside scan footprint */}
                {previewCandidateProfile?.places.map((p) => {
                  const disabled = disabledPlaceIds.has(p.id);
                  return (
                    <AdvancedMarker
                      key={p.id}
                      position={{ lat: p.lat, lng: p.lng }}
                      title={`${p.name} (${getGeoArchetypeLabelRu(p.archetype)}, ${p.distanceMeters} м)`}
                      onClick={() => handleTogglePlaceId(p.id)}
                    >
                      <div
                        className="w-3.5 h-3.5 rounded-full border-2 border-[#0f172a] shadow-md transition-opacity"
                        style={{
                          backgroundColor: p.color,
                          opacity: disabled ? 0.25 : 0.96,
                        }}
                      />
                    </AdvancedMarker>
                  );
                })}
                {routeOrigin && (
                  <AdvancedMarker
                    position={{ lat: routeOrigin.lat, lng: routeOrigin.lng }}
                    title={`Старт: ${routeOrigin.title}`}
                  >
                    <Pin background="#3b82f6" borderColor="#1e3a8a" glyphColor="#ffffff" glyphText="A" />
                  </AdvancedMarker>
                )}
                {routeDestination && (
                  <AdvancedMarker
                    position={{ lat: routeDestination.lat, lng: routeDestination.lng }}
                    title={`Финиш: ${routeDestination.title}`}
                  >
                    <Pin background="#ef4444" borderColor="#7f1d1d" glyphColor="#ffffff" glyphText="B" />
                  </AdvancedMarker>
                )}
              </GoogleMap>
            </>
          )}
        </div>

        {/* Right Sidebar: Real-World 3D Geo Studio + Routes API */}
        <div className="flex flex-col gap-3">
          <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-pixel text-xs text-[#4ade80]">3D-мир по реальному месту</div>
              {selectedPoint && (
                <span className="text-[10px] font-mono text-[#86efac]">
                  R={scanFootprintMeters}м
                </span>
              )}
            </div>

            {selectedPoint ? (
              <>
                <div className="text-xs font-semibold text-white break-words leading-snug">
                  {selectedPoint.title}
                </div>
                {selectedPoint.address && (
                  <div className="text-[11px] text-[#cbd5e1] break-words leading-snug">
                    {selectedPoint.address}
                  </div>
                )}
                <div className="text-[10px] font-mono text-[#93c5fd]">
                  {formatLatLngRu(selectedPoint.lat, selectedPoint.lng)}
                </div>

                {/* Scale selector: 3 presets */}
                <div className="flex flex-col gap-1 pt-0.5">
                  <span className="text-[10px] text-[#94a3b8]">Масштаб зоны (13×13 рельеф):</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['block', 'Квартал 3м'],
                        ['district', 'Район 5м'],
                        ['landscape', 'Горы 16м'],
                      ] as const
                    ).map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setScalePreset(preset)}
                        data-testid={`gmaps-scale-${preset}`}
                        className={`${
                          scalePreset === preset ? 'mc-btn-primary' : 'mc-btn'
                        } py-1 px-1 font-pixel text-[8px] sm:text-[9px] cursor-pointer`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Relief Boost + Mode selector */}
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] text-[#94a3b8]">Высоты рельефа:</span>
                    <button
                      type="button"
                      onClick={() => setReliefBoost((v) => !v)}
                      data-testid="gmaps-relief-toggle"
                      className={`${
                        reliefBoost ? 'mc-btn-primary' : 'mc-btn'
                      } py-1 px-1.5 font-pixel text-[9px] cursor-pointer`}
                    >
                      {reliefBoost ? 'Усилен ×1.7' : 'Реалист ×1.0'}
                    </button>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] text-[#94a3b8]">Режим игры:</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTargetMode((m) => (m === 'creative' ? 'survival' : 'creative'))
                      }
                      data-testid="gmaps-mode-toggle"
                      className={`${
                        targetMode === 'creative' ? 'mc-btn-primary' : 'mc-btn'
                      } py-1 px-1.5 font-pixel text-[9px] cursor-pointer`}
                    >
                      {targetMode === 'creative' ? 'Творч. (полёт)' : 'Выживание'}
                    </button>
                  </div>
                </div>

                {/* Real Weather & Solar Time Sync checkbox */}
                <label className="flex items-center gap-2 text-[11px] text-[#e2e8f0] cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={syncEnvironment}
                    onChange={(e) => setSyncEnvironment(e.target.checked)}
                    data-testid="gmaps-sync-env-checkbox"
                    className="accent-[#22c55e] w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Реальная погода и время суток</span>
                </label>

                {/* Scanned Preview Panel: Elevation Sparkline + Weather/Time + Interactive Place Checklist */}
                {previewCandidateProfile && scanCache ? (
                  <div
                    className="bg-[#11151d] border border-[#22c55e]/45 p-2 flex flex-col gap-1.5"
                    data-testid="gmaps-scan-preview"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#4ade80] font-semibold">
                        {tBiome(previewCandidateProfile.baseBiome)}
                        {previewCandidateProfile.isCoastal
                          ? ' · Берег'
                          : previewCandidateProfile.carveRiverValley
                            ? ' · Река'
                            : ''}
                      </span>
                      <span className="font-mono text-[#93c5fd]">
                        {Math.round(previewCandidateProfile.minElevationM)}…
                        {Math.round(previewCandidateProfile.maxElevationM)} м
                      </span>
                    </div>

                    <ElevationSparkline
                      curve={previewSparklineCurve}
                      minM={previewCandidateProfile.minElevationM}
                      maxM={previewCandidateProfile.maxElevationM}
                      riverElevM={previewCandidateProfile.riverWaterElevM}
                      isCoastal={previewCandidateProfile.isCoastal}
                    />

                    {/* Real-world time & live weather */}
                    <div
                      className="flex items-center justify-between gap-1 text-[10px] bg-[#18202c] px-2 py-1 border border-white/10"
                      data-testid="gmaps-env-preview"
                    >
                      <span className="text-[#fde68a] font-mono">
                        {scanCache.environment.localTimeLabel}
                        {typeof scanCache.environment.temperatureC === 'number'
                          ? ` · ${scanCache.environment.temperatureC > 0 ? '+' : ''}${Math.round(scanCache.environment.temperatureC)}°C`
                          : ''}
                      </span>
                      <span className="text-[#cbd5e1] truncate">
                        {scanCache.environment.conditionText ||
                          (scanCache.environment.minecraftWeather === 'rain'
                            ? 'Дождь'
                            : scanCache.environment.minecraftWeather === 'snow'
                              ? 'Снег'
                              : scanCache.environment.isDaytime
                                ? 'Ясно (день)'
                                : 'Ясно (ночь)')}
                      </span>
                    </div>

                    {/* Interactive Checklist of Real Buildings to Build in 3D */}
                    <div className="flex items-center justify-between text-[10px] text-[#94a3b8] pt-0.5">
                      <span>
                        Объекты в 3D ({enabledPlacesCount}/{previewCandidateProfile.places.length}):
                      </span>
                      {disabledPlaceIds.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setDisabledPlaceIds(new Set())}
                          className="text-[#4ade80] hover:underline cursor-pointer"
                        >
                          Вкл. все
                        </button>
                      )}
                    </div>

                    {previewCandidateProfile.places.length > 0 ? (
                      <div
                        className="max-h-32 overflow-y-auto flex flex-col gap-1 pr-0.5"
                        data-testid="gmaps-places-checklist"
                      >
                        {previewCandidateProfile.places.map((p) => {
                          const checked = !disabledPlaceIds.has(p.id);
                          return (
                            <label
                              key={p.id}
                              className="flex items-center gap-1.5 text-[10px] text-[#e2e8f0] hover:bg-white/5 px-1 py-0.5 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleTogglePlaceId(p.id)}
                                className="accent-[#22c55e] w-3 h-3 shrink-0 cursor-pointer"
                              />
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: p.color }}
                              />
                              <span className="truncate flex-1" title={p.name}>
                                {p.name}
                              </span>
                              <span className="text-[9px] text-[#94a3b8] font-mono shrink-0">
                                {typeof p.rating === 'number' ? `★${p.rating.toFixed(1)}` : `${p.distanceMeters}м`}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-[10px] text-[#94a3b8] italic">
                        Природная зона — рельеф построится без городской застройки.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#111318] border border-[#22c55e]/30 px-2 py-1.5 text-[10px] text-[#cbd5e1] leading-snug">
                    Нажмите «Сканировать» для предпросмотра профиля высот, погоды и выбора зданий — или сразу «Построить 3D-мир».
                  </div>
                )}

                {/* Primary Actions: Scan Preview + Build 3D World */}
                <div className="flex flex-col gap-1.5 pt-0.5">
                  <div className="grid grid-cols-[auto_1fr] gap-1.5">
                    <button
                      type="button"
                      disabled={scanning || buildingWorld}
                      data-testid="gmaps-scan-btn"
                      onClick={() => void handleScanPreview()}
                      className="mc-btn py-2 px-2.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                    >
                      {scanning ? '...' : activeScanMatchesSelection ? 'Обновить' : 'Сканировать'}
                    </button>
                    <button
                      type="button"
                      disabled={buildingWorld || scanning}
                      data-testid="gmaps-create-world-btn"
                      onClick={() => void handleBuildRealWorld()}
                      className="mc-btn-primary py-2 px-2.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                    >
                      {buildingWorld ? 'Строим 3D...' : 'Построить 3D-мир'}
                    </button>
                  </div>
                  {isPlayingWorld && onAddWaypointFromMap && (
                    <button
                      type="button"
                      data-testid="gmaps-add-waypoint-btn"
                      onClick={() =>
                        handleAddSelectedWaypoint(
                          sanitizeMapsWaypointName(
                            selectedPoint.title,
                            selectedPoint.lat,
                            selectedPoint.lng,
                          ),
                        )
                      }
                      className="mc-btn w-full py-1.5 px-2.5 font-pixel text-[10px] cursor-pointer"
                    >
                      Добавить метку в мир
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRouteOrigin(selectedPoint)}
                      className="mc-btn py-1 px-2 font-pixel text-[9px] cursor-pointer"
                    >
                      Точка A (Старт)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRouteDestination(selectedPoint)}
                      className="mc-btn py-1 px-2 font-pixel text-[9px] cursor-pointer"
                    >
                      Точка B (Финиш)
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-[11px] text-[#94a3b8] leading-relaxed">
                Найдите любой город, гору, парк или улицу выше — или кликните в любую точку карты. Игра отсканирует рельеф 13×13, реальные здания с 3D-табличками и текущую погоду места!
              </div>
            )}
          </div>

          {/* Routes API (New) Card */}
          <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
            <div className="font-pixel text-xs text-[#60a5fa]">Маршрут (Routes API)</div>
            <div className="text-[11px] text-[#cbd5e1] space-y-1">
              <div className="truncate">
                <span className="text-[#60a5fa] font-bold">A:</span>{' '}
                {routeOrigin ? routeOrigin.title : 'не выбрана'}
              </div>
              <div className="truncate">
                <span className="text-[#f87171] font-bold">B:</span>{' '}
                {routeDestination ? routeDestination.title : 'не выбрана'}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['DRIVE', 'Авто'],
                  ['WALK', 'Пешком'],
                  ['BICYCLE', 'Вело'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTravelMode(mode)}
                  className={`${
                    travelMode === mode ? 'mc-btn-primary' : 'mc-btn'
                  } py-1 px-1 font-pixel text-[9px] cursor-pointer`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!routeOrigin || !routeDestination || computingRoute}
                onClick={() => void handleComputeRoute()}
                data-testid="gmaps-route-btn"
                className="mc-btn-primary flex-1 py-1.5 px-2 font-pixel text-[10px] cursor-pointer disabled:opacity-50"
              >
                {computingRoute ? 'Расчёт...' : 'Построить'}
              </button>
              {(routeOrigin || routeDestination || routeSummary) && (
                <button
                  type="button"
                  onClick={() => {
                    clearRoutePolylines();
                    setRouteOrigin(null);
                    setRouteDestination(null);
                    setRouteSummary(null);
                  }}
                  className="mc-btn px-2 py-1.5 font-pixel text-[10px] cursor-pointer"
                >
                  Сброс
                </button>
              )}
            </div>
            {routeSummary && (
              <>
                <div className="bg-[#111318] border border-[#22c55e]/40 px-2.5 py-1.5 text-[11px] text-[#dcfce7] flex justify-between">
                  <span>Дистанция: <strong>{routeSummary.distanceText}</strong></span>
                  <span>Время: <strong>{routeSummary.durationText}</strong></span>
                </div>
                {routeOrigin && (
                  <button
                    type="button"
                    disabled={buildingWorld}
                    data-testid="gmaps-build-route-world-btn"
                    onClick={() => void handleBuildRealWorld(routeOrigin)}
                    className="mc-btn-primary w-full py-1.5 px-2 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                  >
                    {buildingWorld ? 'Строим дорогу...' : 'Проложить маршрут A→B в 3D'}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="text-[10px] text-[#94a3b8] px-1">
            Текущий сид мира: <span className="font-mono text-[#e2e8f0]">{currentSeed}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GoogleMapsModal({
  currentSeed,
  currentMode = 'creative',
  isPlayingWorld,
  onBuildGeoWorld,
  onStartGeoDemo,
  onAddWaypointFromMap,
  onBackToIntegrations,
  onClose,
}: GoogleMapsModalProps) {
  const [apiKey, setApiKey] = useState<string>(BUILD_TIME_MAPS_KEY);
  const [resolvingKey, setResolvingKey] = useState<boolean>(!BUILD_TIME_MAPS_KEY);

  const handleLaunchParisDemo = useCallback(() => {
    if (onStartGeoDemo) {
      onStartGeoDemo();
    } else {
      onBuildGeoWorld(buildSyntheticGeoDemoProfile(), currentMode);
    }
  }, [currentMode, onBuildGeoWorld, onStartGeoDemo]);

  useEffect(() => {
    if (BUILD_TIME_MAPS_KEY) return;
    let cancelled = false;
    fetch('/api/maps-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { apiKey?: string } | null) => {
        if (!cancelled && data?.apiKey) {
          setApiKey(data.apiKey);
        }
      })
      .catch(() => {
        // Ignore network errors; fallback UI will guide user
      })
      .finally(() => {
        if (!cancelled) setResolvingKey(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Google Карты"
    >
      <div
        className="mc-panel-dark relative w-full max-w-[1100px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="gmaps-modal"
      >
        <div className="flex flex-wrap items-center justify-between border-b-2 border-black/40 pb-3 mb-3 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Google Карты · Реальный мир в 3D
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">
              Выберите точку на Земле — игра перенесёт рельеф 13×13, архитектуру, здания с 3D-лучами, дороги и погоду в Minecraft
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button
              type="button"
              data-testid="gmaps-paris-demo-btn"
              onClick={handleLaunchParisDemo}
              className="mc-btn-primary px-2.5 py-1.5 font-pixel text-xs cursor-pointer"
            >
              Демо 3D-город (Париж)
            </button>
            {onBackToIntegrations && (
              <button
                type="button"
                data-testid="gmaps-back-integrations-btn"
                onClick={onBackToIntegrations}
                className="mc-btn px-2.5 py-1.5 font-pixel text-xs cursor-pointer"
              >
                ← Интеграции
              </button>
            )}
            <button
              type="button"
              data-testid="gmaps-close-btn"
              onClick={onClose}
              className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>

        {resolvingKey ? (
          <div className="h-[380px] flex items-center justify-center text-xs text-[#cbd5e1] bg-[#0f172a] border-2 border-black/80">
            Инициализация Google Карт...
          </div>
        ) : !apiKey ? (
          <div className="bg-[#1e293b]/90 border-2 border-[#f59e0b]/60 p-5 text-center flex flex-col items-center gap-3">
            <p className="text-xs text-[#fde68a] max-w-lg">
              Ключ Google Maps Platform пока не активен в текущем окружении. Вы можете сразу запустить готовый 3D-район Парижа с реальными координатами, Эйфелевой башней, кварталами и аэроблётом!
            </p>
            <button
              type="button"
              onClick={handleLaunchParisDemo}
              className="mc-btn-primary px-4 py-2 font-pixel text-xs cursor-pointer"
            >
              Построить 3D-Париж без ключа API
            </button>
          </div>
        ) : (
          <APIProvider
            apiKey={apiKey}
            language="ru"
            region="US"
            libraries={['marker', 'places', 'routes', 'elevation']}
          >
            <GoogleMapsInteractiveContent
              currentSeed={currentSeed}
              currentMode={currentMode}
              isPlayingWorld={isPlayingWorld}
              onBuildGeoWorld={onBuildGeoWorld}
              onAddWaypointFromMap={onAddWaypointFromMap}
            />
          </APIProvider>
        )}
      </div>
    </div>
  );
}
