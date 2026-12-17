import {
  getGeoArchStyleLabelRu,
  getGeoArchetypeLabelRu,
  type GeoArchStyle,
  type GeoTrackingVector,
  type GeoUrbanDensity,
  type GeoWorldPlace,
} from '../game/geoWorld';

interface IconProps {
  className?: string;
}

function MapPin({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function X({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function Plane({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
    </svg>
  );
}

function Compass({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );
}

function Navigation({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </svg>
  );
}

export interface GeoExplorerLocationInfo {
  placeName: string;
  address?: string;
  lat: number;
  lng: number;
  elevationM: number;
  metersPerBlock: number;
  radiusBlocks: number;
  archStyle: GeoArchStyle;
  urbanDensity: GeoUrbanDensity;
  placesCount: number;
  places: GeoWorldPlace[];
  discoveredIds: string[];
  trackedPlace: GeoTrackingVector | null;
  aerialTourActive: boolean;
  aerialTourCaption: string | null;
  weatherText: string | null;
  temperatureC: number | null;
  localTimeLabel: string | null;
  routeSummary?: string;
}

interface GeoExplorerModalProps {
  geo: GeoExplorerLocationInfo;
  onTrackPlace: (placeId: string | null) => void;
  onTeleportPlace: (placeId: string) => void;
  onToggleAerialTour: () => void;
  onOpenMaps: () => void;
  onClose: () => void;
}

export function GeoExplorerModal({
  geo,
  onTrackPlace,
  onTeleportPlace,
  onToggleAerialTour,
  onOpenMaps,
  onClose,
}: GeoExplorerModalProps) {
  const discoveredSet = new Set(geo.discoveredIds);
  const discoveredCount = discoveredSet.size;
  const totalCount = geo.places.length;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Навигатор 3D-мира по реальному месту"
      data-testid="geo-explorer-modal"
    >
      <div className="mc-panel w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b-2 border-black/50 bg-[#242424]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#8cc868] shrink-0" />
              <h2 className="font-pixel text-sm sm:text-base text-white truncate">{geo.placeName}</h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#c6c6c6] font-mono">
              <span>
                {geo.lat.toFixed(4)}°, {geo.lng.toFixed(4)}°
              </span>
              <span>Высота: {geo.elevationM} м</span>
              <span className="text-[#8cc868]">{getGeoArchStyleLabelRu(geo.archStyle)}</span>
              {geo.weatherText && (
                <span className="text-[#e6e6e6]">
                  {geo.weatherText}
                  {typeof geo.temperatureC === 'number' ? ` · ${Math.round(geo.temperatureC)}°C` : ''}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть навигатор места"
            className="mc-btn w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary & Quick Actions */}
        <div className="px-4 py-2.5 bg-[#1c1c1c] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#e6e6e6] font-semibold">
              Открыто мест: {discoveredCount} / {totalCount}
            </span>
            {geo.routeSummary && (
              <span className="hidden sm:inline text-[#ffdf6b] border-l border-white/15 pl-2">
                {geo.routeSummary}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAerialTour}
              data-testid="geo-toggle-tour-btn"
              className={`mc-btn px-3 py-1.5 text-xs flex items-center gap-1.5 ${
                geo.aerialTourActive ? 'mc-btn-primary' : ''
              }`}
            >
              <Plane className="w-3.5 h-3.5" />
              <span>{geo.aerialTourActive ? 'Остановить тур' : '3D-облёт района'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenMaps}
              className="mc-btn px-3 py-1.5 text-xs flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Другое место</span>
            </button>
          </div>
        </div>

        {/* Nearby Real-World Places List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 bg-[#141414]">
          {geo.places.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">
              Поблизости не найдено отмеченных объектов. Исследуйте природный рельеф этого места!
            </p>
          ) : (
            geo.places.map((place) => {
              const isTracked = geo.trackedPlace?.placeId === place.id;
              const isDiscovered = discoveredSet.has(place.id);
              return (
                <div
                  key={place.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 border-2 ${
                    isTracked
                      ? 'bg-[#262312] border-amber-400/70'
                      : isDiscovered
                        ? 'bg-[#13241a] border-emerald-500/40'
                        : 'bg-[#202020] border-black/60'
                  }`}
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    <span
                      className="mt-1 w-3 h-3 shrink-0 border border-black/60"
                      style={{ backgroundColor: place.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-white truncate">
                        {isDiscovered ? '✓ ' : ''}
                        {place.name}
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-2">
                        <span>{getGeoArchetypeLabelRu(place.archetype)}</span>
                        <span>· {place.distanceMeters} м</span>
                        {typeof place.rating === 'number' && (
                          <span className="text-amber-300">· ★ {place.rating.toFixed(1)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTrackPlace(isTracked ? null : place.id)}
                      className={`mc-btn px-2.5 py-1.5 text-[11px] flex items-center gap-1 ${
                        isTracked ? 'mc-btn-primary' : ''
                      }`}
                    >
                      <Navigation className="w-3 h-3" />
                      <span>{isTracked ? 'Снять' : 'GPS-луч'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onTeleportPlace(place.id);
                        onClose();
                      }}
                      className="mc-btn px-2.5 py-1.5 text-[11px]"
                    >
                      Телепорт
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
