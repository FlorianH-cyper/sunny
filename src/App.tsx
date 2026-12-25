import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { type MapLayerMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import * as SunCalc from 'suncalc'
import type { FeatureCollection, Point } from 'geojson'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import {
  makeShadowsGeoJson,
  MAP_FOCUS,
  type Position,
} from './shadows'
import {
  BuildingDataCache,
  boundsContain,
  getDynamicShadowBuffer,
  getBuildingDataTiles,
  getGeoJsonBounds,
  getViewportQueryBounds,
  MIN_DATA_ZOOM,
  mergeBuildingDataResults,
  type Bounds,
  type Building,
  type ShadowPart,
} from './berlinData'
import {
  fetchHourlyWeather,
  getWeatherForHour,
  getWeatherOverlay,
  type HourlyWeather,
} from './weather'
import { getDayNightTheme } from './dayNight'
import { filterCafes, filterRestaurants, type OutdoorSeating } from './cafes'
import {
  createBuildingFootprintLookup,
  createShadowLookup,
  getCafeSunMarkerColor,
  getNearbyCafeSunEstimate,
  getCafeSunStatusLabel,
  type CafeSunStatus,
} from './cafeSun'
import './App.css'

maplibregl.setWorkerUrl(mapLibreWorkerUrl)

const MAP_INITIAL_CENTER: Position = [13.403013, 52.525395]
type VenueType = 'cafe' | 'restaurant'
type VenueBaseProperties = {
  osm_type: string
  osm_id: number
  name: string
  outdoor_seating: OutdoorSeating
  address: string
  cuisine: string
  opening_hours: string
  website: string
}
type VenueProperties = VenueBaseProperties & { venue_type: VenueType }
type VenueCollection = FeatureCollection<Point, VenueProperties>
type VenueSunCollection = FeatureCollection<Point, VenueProperties & { sun_status: CafeSunStatus }>
type SelectedVenue = { properties: VenueProperties; position: Position }
type CameraBookmark = { center: Position; zoom: number; pitch: number; bearing: number }
const EMPTY_VENUES: VenueCollection = { type: 'FeatureCollection', features: [] }
const BERLIN_OVERVIEW_CENTER: Position = [13.405, 52.52]

function addVenueType(
  collection: FeatureCollection<Point, VenueBaseProperties>,
  venueType: VenueType,
): VenueCollection {
  return {
    type: 'FeatureCollection',
    features: collection.features.map((feature) => ({
      ...feature,
      properties: { ...feature.properties, venue_type: venueType },
    })),
  }
}

function getVenueProperties(feature: maplibregl.MapGeoJSONFeature): VenueProperties | null {
  const properties = feature.properties
  const osmType = String(properties?.osm_type ?? '')
  const osmId = Number(properties?.osm_id)
  const rawVenueType = String(properties?.venue_type ?? '')
  const outdoorSeating = String(properties?.outdoor_seating ?? '')
  if (
    !['node', 'way', 'relation'].includes(osmType) ||
    !Number.isSafeInteger(osmId) ||
    !['cafe', 'restaurant'].includes(rawVenueType) ||
    !['yes', 'no', 'unknown'].includes(outdoorSeating)
  ) return null
  const venueType: VenueType = rawVenueType === 'cafe' ? 'cafe' : 'restaurant'
  const seating: OutdoorSeating = outdoorSeating === 'yes'
    ? 'yes'
    : outdoorSeating === 'no'
      ? 'no'
      : 'unknown'

  return {
    venue_type: venueType as VenueType,
    osm_type: osmType,
    osm_id: osmId,
    name: String(properties?.name ?? 'Unnamed place'),
    outdoor_seating: seating,
    address: String(properties?.address ?? ''),
    cuisine: String(properties?.cuisine ?? ''),
    opening_hours: String(properties?.opening_hours ?? ''),
    website: String(properties?.website ?? ''),
  }
}

function appendVenuePopupDetail(container: HTMLElement, label: string, value: string) {
  if (!value) return
  const row = document.createElement('div')
  row.className = 'venue-popup-detail'
  const name = document.createElement('span')
  name.className = 'venue-popup-detail-label'
  name.textContent = label
  const detail = document.createElement('span')
  detail.textContent = value
  row.append(name, detail)
  container.append(row)
}

function makeVenuePopupContent(
  venue: VenueProperties,
  position: Position,
  sunStatus: CafeSunStatus,
) {
  const content = document.createElement('div')
  content.className = 'venue-popup'
  const name = document.createElement('strong')
  name.className = 'venue-popup-name'
  name.textContent = venue.name
  const heading = document.createElement('div')
  heading.className = 'venue-popup-heading'
  const kind = document.createElement('span')
  kind.textContent = venue.venue_type === 'cafe' ? 'Cafe' : 'Restaurant'
  const sun = document.createElement('span')
  sun.className = 'venue-popup-sun'
  sun.textContent = getCafeSunStatusLabel(sunStatus)
  heading.append(kind, sun)
  content.append(name, heading)

  const seating = venue.outdoor_seating === 'yes'
    ? 'Outdoor seating'
    : venue.outdoor_seating === 'no'
      ? 'No outdoor seating'
      : 'Outdoor seating info unavailable'
  appendVenuePopupDetail(content, 'Seating', seating)
  appendVenuePopupDetail(content, 'Address', venue.address)
  appendVenuePopupDetail(content, 'Cuisine', venue.cuisine)
  appendVenuePopupDetail(content, 'Hours', venue.opening_hours)

  if (venue.website) {
    try {
      const website = new URL(
        /^https?:\/\//i.test(venue.website) ? venue.website : `https://${venue.website}`,
      )
      if (website.protocol === 'http:' || website.protocol === 'https:') {
        const websiteLink = document.createElement('a')
        websiteLink.className = 'venue-popup-link'
        websiteLink.href = website.href
        websiteLink.target = '_blank'
        websiteLink.rel = 'noopener noreferrer'
        websiteLink.textContent = 'Visit website'
        content.append(websiteLink)
      }
    } catch {
      // Ignore malformed website tags in source data.
    }
  }

  const mapsUrl = new URL('https://www.google.com/maps/search/')
  mapsUrl.searchParams.set('api', '1')
  mapsUrl.searchParams.set(
    'query',
    `${venue.name} ${venue.address} (${position[1]}, ${position[0]})`,
  )
  const mapsLink = document.createElement('a')
  mapsLink.className = 'venue-popup-link venue-popup-maps-link'
  mapsLink.href = mapsUrl.href
  mapsLink.target = '_blank'
  mapsLink.rel = 'noopener noreferrer'
  mapsLink.textContent = 'Google Maps · ratings & reviews'
  content.append(mapsLink)

  const attribution = document.createElement('small')
  attribution.className = 'venue-popup-attribution'
  attribution.textContent = 'Place details from OpenStreetMap'
  content.append(attribution)
  return content
}

function makeBuildingsGeoJson(buildings: Building[]) {
  const closeRing = (ring: Position[]) => {
    const first = ring[0]
    const last = ring[ring.length - 1]
    return first && last && first[0] === last[0] && first[1] === last[1]
      ? ring
      : [...ring, first]
  }

  return {
    type: 'FeatureCollection',
    features: buildings.map((building) => ({
      type: 'Feature',
      id: building.id,
      properties: {
        id: building.id,
        name: building.name,
        height: building.height,
        heightRange: building.heightRange,
        heightPartCount: building.heightPartCount,
        focus: building.focus,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [building.polygon, ...building.holes].map(closeRing),
      },
    })),
  }
}

function makeNightOverlayGeoJson(bounds: Bounds): FeatureCollection {
  const west = bounds.west - 0.55
  const south = bounds.south - 0.55
  const east = bounds.east + 0.55
  const north = bounds.north + 0.55
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ]],
      },
    }],
  }
}

function positionInBounds(position: Position, bounds: Bounds) {
  return position[0] >= bounds.west &&
    position[0] <= bounds.east &&
    position[1] >= bounds.south &&
    position[1] <= bounds.north
}

function formatTime(date: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function dateFromValue(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function dateToValue(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function DatePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [isOpen, setIsOpen] = useState(false)
  const [visibleMonth, setVisibleMonth] = useState(() => dateFromValue(value))
  const pickerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedDate = dateFromValue(value)
  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1)
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate()
  const weekdayOffset = (monthStart.getDay() + 6) % 7
  const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(monthStart)
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(selectedDate)

  useEffect(() => {
    if (!isOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target)) {
        setIsOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('pointerdown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  function changeMonth(offset: number) {
    setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + offset, 1))
  }

  return (
    <div className="date-picker-field" ref={pickerRef}>
      <span id="date-picker-label">Date</span>
      <button
        ref={triggerRef}
        className="date-picker-trigger"
        type="button"
        aria-label={`Date: ${dateLabel}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          if (!isOpen) setVisibleMonth(selectedDate)
          setIsOpen((open) => !open)
        }}
      >
        {dateLabel}
        <span aria-hidden="true">▾</span>
      </button>
      {isOpen && (
        <div className="date-picker-popover" role="dialog" aria-label="Choose a date">
          <div className="date-picker-header">
            <button type="button" aria-label="Previous month" onClick={() => changeMonth(-1)}>‹</button>
            <strong>{monthLabel}</strong>
            <button type="button" aria-label="Next month" onClick={() => changeMonth(1)}>›</button>
          </div>
          <div className="date-picker-weekdays" aria-hidden="true">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="date-picker-days">
            {Array.from({ length: weekdayOffset }, (_, index) => (
              <span className="date-picker-empty" key={`empty-${index}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1
              const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day)
              const dateValue = dateToValue(date)
              const isSelected = dateValue === value
              return (
                <button
                  className={isSelected ? 'is-selected' : undefined}
                  type="button"
                  key={day}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChange(dateValue)
                    setIsOpen(false)
                  }}
                >
                  {day}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function App() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const popup = useRef<maplibregl.Popup | null>(null)
  const weatherMarker = useRef<maplibregl.Marker | null>(null)
  const shadowFadeFrame = useRef<number | null>(null)
  const selectedVenuePulseFrame = useRef<number | null>(null)
  const is3DRef = useRef(true)
  const savedCamera = useRef<CameraBookmark | null>(null)
  const shadowWorker = useRef<Worker | null>(null)
  const shadowRequestId = useRef(0)
  const shadowDataVersion = useRef(0)
  const [dateValue, setDateValue] = useState(() => dateToValue(new Date()))
  const [minuteValue, setMinuteValue] = useState(12 * 60)
  const [weatherLocation, setWeatherLocation] = useState<Position>(MAP_INITIAL_CENTER)
  const [mapReady, setMapReady] = useState(false)
  const [is3D, setIs3D] = useState(true)
  const [canReturnToCamera, setCanReturnToCamera] = useState(false)
  const [showMapInfo, setShowMapInfo] = useState(false)
  const [venueType, setVenueType] = useState<VenueType>('cafe')
  const [venues, setVenues] = useState<VenueCollection>(EMPTY_VENUES)
  const [outdoorSeatingOnly, setOutdoorSeatingOnly] = useState(true)
  const [weatherResult, setWeatherResult] = useState<{
    key: string
    status: 'ready' | 'error'
    forecast: HourlyWeather[]
  } | null>(null)
  const [selectedVenue, setSelectedVenue] = useState<SelectedVenue | null>(null)
  const [viewportBounds, setViewportBounds] = useState<Bounds | null>(null)
  const [buildings, setBuildings] = useState<Building[]>([])
  const [shadowParts, setShadowParts] = useState<ShadowPart[]>([])
  const [shadowsGeoJson, setShadowsGeoJson] = useState<ReturnType<typeof makeShadowsGeoJson>>({
    type: 'FeatureCollection',
    features: [],
  })
  const [dataStatus, setDataStatus] = useState<
    'loading-boundary' | 'zoom' | 'loading' | 'ready' | 'too-dense' | 'outside' | 'error'
  >('loading-boundary')
  const [shadowStatus, setShadowStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const buildingsRef = useRef<Building[]>([])
  const shadowPartsRef = useRef<ShadowPart[]>([])
  const buildingDataCache = useRef(new BuildingDataCache())
  const reloadBuildingData = useRef<(() => void) | null>(null)

  useEffect(() => {
    buildingsRef.current = buildings
  }, [buildings])

  useEffect(() => {
    is3DRef.current = is3D
  }, [is3D])

  useEffect(() => {
    if (!showMapInfo) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowMapInfo(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [showMapInfo])

  function saveCameraBeforeFocus(currentMap = map.current) {
    if (!currentMap || savedCamera.current) return
    const center = currentMap.getCenter()
    savedCamera.current = {
      center: [center.lng, center.lat],
      zoom: currentMap.getZoom(),
      pitch: currentMap.getPitch(),
      bearing: currentMap.getBearing(),
    }
    setCanReturnToCamera(true)
  }

  function focusVenue(venue: SelectedVenue, currentMap = map.current) {
    if (!currentMap) return
    saveCameraBeforeFocus(currentMap)
    setSelectedVenue(venue)
    currentMap.easeTo({
      center: venue.position,
      zoom: Math.max(currentMap.getZoom(), 18),
      pitch: is3DRef.current ? 58 : 0,
      bearing: is3DRef.current ? -18 : 0,
      duration: 850,
    })
  }

  function clearVenueFocus() {
    savedCamera.current = null
    setCanReturnToCamera(false)
    setSelectedVenue(null)
    popup.current?.remove()
  }

  function goToOverview() {
    const currentMap = map.current
    if (!currentMap) return
    clearVenueFocus()
    currentMap.easeTo({
      center: BERLIN_OVERVIEW_CENTER,
      zoom: 11.5,
      pitch: is3DRef.current ? 25 : 0,
      bearing: 0,
      duration: 900,
    })
  }

  function goToBuildingView() {
    const currentMap = map.current
    if (!currentMap) return
    clearVenueFocus()
    is3DRef.current = true
    setIs3D(true)
    currentMap.easeTo({
      zoom: MIN_DATA_ZOOM,
      pitch: 58,
      bearing: -18,
      duration: 800,
    })
  }

  function returnToSavedCamera() {
    const currentMap = map.current
    const camera = savedCamera.current
    if (!currentMap || !camera) return
    currentMap.easeTo({ ...camera, duration: 800 })
    clearVenueFocus()
  }

  function toggle3DView() {
    const nextIs3D = !is3DRef.current
    is3DRef.current = nextIs3D
    setIs3D(nextIs3D)
    map.current?.easeTo({
      pitch: nextIs3D ? 58 : 0,
      bearing: nextIs3D ? -18 : 0,
      duration: 700,
    })
  }

  const selectedDate = useMemo(() => {
    const [year, month, day] = dateValue.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    date.setHours(Math.floor(minuteValue / 60), minuteValue % 60, 0, 0)
    return date
  }, [dateValue, minuteValue])
  const shadowLookup = useMemo(
    () => createShadowLookup(shadowsGeoJson.features[0]?.geometry ?? null),
    [shadowsGeoJson],
  )
  const buildingFootprintLookup = useMemo(
    () => createBuildingFootprintLookup(buildings),
    [buildings],
  )
  const selectedDateRef = useRef(selectedDate)
  const weatherRequest = useMemo(() => ({
    latitude: weatherLocation[1],
    longitude: weatherLocation[0],
  }), [weatherLocation])
  const weatherRequestKey = `${weatherRequest.latitude},${weatherRequest.longitude}`
  const activeVenues = useMemo<VenueCollection>(() => ({
    type: 'FeatureCollection',
    features: venues.features.filter((venue) => venue.properties.venue_type === venueType),
  }), [venues, venueType])
  const visibleVenues = useMemo(
    () => venueType === 'cafe'
      ? filterCafes(activeVenues, outdoorSeatingOnly)
      : filterRestaurants(activeVenues, outdoorSeatingOnly),
    [activeVenues, outdoorSeatingOnly, venueType],
  )

  useEffect(() => {
    selectedDateRef.current = selectedDate
  }, [selectedDate])

  useEffect(() => {
    const worker = new Worker(new URL('./shadows.worker.ts', import.meta.url), {
      type: 'module',
    })
    shadowWorker.current = worker
    worker.onmessage = (event: MessageEvent<{
      id: number
      geoJson?: ReturnType<typeof makeShadowsGeoJson>
      error?: string
    }>) => {
      if (event.data.id !== shadowRequestId.current) return
      if (event.data.error) {
        console.error(new Error(`Shadow calculation failed: ${event.data.error}`))
        setShadowStatus('error')
        return
      }
      if (event.data.geoJson) {
        setShadowsGeoJson(event.data.geoJson)
        setShadowStatus('ready')
      }
    }
    worker.onerror = (event) => {
      console.error(new Error(`Shadow worker failed: ${event.message}`))
      setShadowStatus('error')
    }
    return () => {
      worker.terminate()
      shadowWorker.current = null
    }
  }, [])

  useEffect(() => {
    const worker = shadowWorker.current
    if (!worker) return
    const version = ++shadowDataVersion.current
    worker.postMessage({
      type: 'set-data',
      version,
      shadowParts: shadowParts.map(({ height, rings }) => ({ height, rings })),
    })
  }, [shadowParts])

  useEffect(() => {
    const requestId = ++shadowRequestId.current
    const timeout = window.setTimeout(() => {
      setShadowStatus('loading')
      shadowWorker.current?.postMessage({
        type: 'calculate',
        id: requestId,
        version: shadowDataVersion.current,
        timestamp: selectedDate.getTime(),
      })
    }, 180)
    return () => window.clearTimeout(timeout)
  }, [selectedDate, shadowParts])

  useEffect(() => {
    const controller = new AbortController()
    fetchHourlyWeather(weatherRequest.latitude, weatherRequest.longitude, controller.signal)
      .then((forecast) => {
        setWeatherResult({ key: weatherRequestKey, status: 'ready', forecast })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.error(error)
        setWeatherResult({ key: weatherRequestKey, status: 'error', forecast: [] })
      })
    return () => controller.abort()
  }, [weatherRequest, weatherRequestKey])

  useEffect(() => {
    weatherMarker.current?.setLngLat(weatherLocation)
  }, [weatherLocation])

  const sun = useMemo(
    () => SunCalc.getPosition(selectedDate, MAP_FOCUS[1], MAP_FOCUS[0]),
    [selectedDate],
  )
  const sunTimes = useMemo(
    () => SunCalc.getTimes(selectedDate, MAP_FOCUS[1], MAP_FOCUS[0]),
    [selectedDate],
  )
  const sunAltitude = sun.altitude
  const sunAzimuth = sun.azimuth
  const dayNightTheme = useMemo(
    () => getDayNightTheme(sunAltitude, sunAzimuth),
    [sunAltitude, sunAzimuth],
  )
  const sunAltitudeRef = useRef(sunAltitude)

  useEffect(() => {
    sunAltitudeRef.current = sunAltitude
  }, [sunAltitude])

  const plotX = (date: Date) => 10 + ((date.getHours() * 60 + date.getMinutes() - 300) / 1020) * 260
  const sunX = plotX(selectedDate)
  const horizonY = 48
  const altitudeScale = 0.55
  const noonAltitude = SunCalc.getPosition(sunTimes.solarNoon, MAP_FOCUS[1], MAP_FOCUS[0]).altitude
  const sunY = Math.max(10, Math.min(62, horizonY - sunAltitude * altitudeScale))
  const sunriseX = sunTimes.sunrise
    ? Math.max(10, Math.min(270, plotX(sunTimes.sunrise)))
    : 10
  const sunsetX = sunTimes.sunset
    ? Math.max(10, Math.min(270, plotX(sunTimes.sunset)))
    : 270
  const arcControlY = horizonY - Math.max(0, noonAltitude) * altitudeScale * 2
  const sunMapLeft = 50 + Math.sin(sunAzimuth) * 38
  const sunMapTop = 74 - Math.max(0, sunAltitude * 180 / Math.PI) * 0.68

  useEffect(() => {
    if (!mapContainer.current || map.current) return

    let cancelled = false
    let nextMap: maplibregl.Map | null = null
    let buildingRequest: AbortController | null = null
    let loadedBounds: Bounds | null = null
    let requestId = 0
    let viewportUpdateTimer: number | null = null
    const boundaryRequest = new AbortController()

    const clearBuildings = () => {
      buildingRequest?.abort()
      buildingDataCache.current.abortAll()
      requestId += 1
      loadedBounds = null
      buildingsRef.current = []
      shadowPartsRef.current = []
      setBuildings([])
      setShadowParts([])
    }

    const initializeMap = async () => {
      try {
        const [boundaryResponse, cafesResponse, restaurantsResponse] = await Promise.all([
          fetch('/data/berlin-neighborhoods.geojson', { signal: boundaryRequest.signal }),
          fetch('/data/berlin-cafes.geojson', { signal: boundaryRequest.signal }),
          fetch('/data/berlin-restaurants.geojson', { signal: boundaryRequest.signal }),
        ])
        if (!boundaryResponse.ok) {
          throw new Error(`District boundaries could not be loaded (${boundaryResponse.status})`)
        }
        if (!cafesResponse.ok) {
          throw new Error(`OpenStreetMap café data could not be loaded (${cafesResponse.status})`)
        }
        if (!restaurantsResponse.ok) {
          throw new Error(`OpenStreetMap restaurant data could not be loaded (${restaurantsResponse.status})`)
        }
        const neighborhoods = await boundaryResponse.json() as FeatureCollection
        const regionBounds = getGeoJsonBounds(neighborhoods)
        const cafeData = await cafesResponse.json() as FeatureCollection<Point, VenueBaseProperties>
        const restaurantData = await restaurantsResponse.json() as FeatureCollection<Point, VenueBaseProperties>
        const cafeVenues = addVenueType(cafeData, 'cafe')
        const restaurantVenues = addVenueType(restaurantData, 'restaurant')
        const venueData: VenueCollection = {
          type: 'FeatureCollection',
          features: [...cafeVenues.features, ...restaurantVenues.features],
        }
        setVenues(venueData)
        if (cancelled || !mapContainer.current) return

        const mapInstance = new maplibregl.Map({
          container: mapContainer.current,
          style: {
            version: 8,
            sources: {
              osm: {
                type: 'raster',
                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                tileSize: 256,
                attribution: '&copy; OpenStreetMap contributors',
              },
            },
            layers: [
              {
                id: 'osm',
                type: 'raster',
                source: 'osm',
              },
            ],
          },
          center: MAP_INITIAL_CENTER,
          zoom: 17,
          pitch: 58,
          bearing: -18,
          minZoom: 9,
          maxZoom: 18,
        })
        nextMap = mapInstance
        map.current = mapInstance
        mapInstance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
        mapInstance.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')

        mapInstance.on('load', () => {
        const initialBounds = mapInstance.getBounds()
        setViewportBounds({
          west: initialBounds.getWest(),
          south: initialBounds.getSouth(),
          east: initialBounds.getEast(),
          north: initialBounds.getNorth(),
        })
          weatherMarker.current = new maplibregl.Marker({ color: '#478b58', scale: 0.8 })
            .setLngLat(MAP_INITIAL_CENTER)
            .addTo(mapInstance)
          mapInstance.addSource('neighborhoods', {
            type: 'geojson',
            data: neighborhoods,
          })
          mapInstance.addSource('buildings', {
            type: 'geojson',
            data: makeBuildingsGeoJson(buildingsRef.current) as FeatureCollection,
          })
          mapInstance.addSource('shadows', {
            type: 'geojson',
            data: makeShadowsGeoJson(selectedDateRef.current, shadowPartsRef.current),
          })
          mapInstance.addSource('night-overlay', {
            type: 'geojson',
            data: makeNightOverlayGeoJson(regionBounds),
          })
          mapInstance.addSource('weather-overlay', {
            type: 'geojson',
            data: makeNightOverlayGeoJson(regionBounds),
          })
          mapInstance.addSource('venues', {
            type: 'geojson',
            data: filterCafes(cafeVenues, true),
            cluster: true,
            clusterMaxZoom: 14,
            clusterRadius: 42,
            clusterProperties: {
              likely_sunny_count: [
                '+',
                ['case', ['==', ['get', 'sun_status'], 'likely-sunny'], 1, 0],
              ],
              unknown_count: [
                '+',
                ['case', ['==', ['get', 'sun_status'], 'unknown'], 1, 0],
              ],
              not_sunny_count: [
                '+',
                ['case', ['==', ['get', 'sun_status'], 'not-sunny'], 1, 0],
              ],
            },
          })
          mapInstance.addSource('selected-venue', {
            type: 'geojson',
            data: EMPTY_VENUES,
          })

          mapInstance.addLayer({
            id: 'neighborhood-fill',
            type: 'fill',
            source: 'neighborhoods',
            paint: {
              'fill-color': '#e5a944',
              'fill-opacity': 0.035,
            },
          })
          mapInstance.addLayer({
            id: 'building-shadows',
            type: 'fill',
            source: 'shadows',
            paint: {
              'fill-color': '#4a4d54',
              'fill-opacity': 0.78,
            },
          })
          mapInstance.addLayer({
            id: 'building-shadows-glow',
            type: 'line',
            source: 'shadows',
            paint: {
              'line-color': '#e9b84b',
              'line-opacity': 0.28,
              'line-width': 2.5,
              'line-blur': 4,
            },
          })
          mapInstance.addLayer({
            id: 'buildings',
            type: 'fill',
            source: 'buildings',
            paint: {
              'fill-color': [
                'case',
                ['boolean', ['get', 'focus'], false],
                '#e97545',
                '#e4a62f',
              ],
              'fill-opacity': 0.88,
              'fill-outline-color': '#7b5317',
            },
            layout: {
              visibility: 'none',
            },
          })
          mapInstance.addLayer({
            id: 'buildings-3d',
            type: 'fill-extrusion',
            source: 'buildings',
            paint: {
              'fill-extrusion-color': [
                'case',
                ['boolean', ['get', 'focus'], false],
                '#df7447',
                '#d99a32',
              ],
              'fill-extrusion-height': [
                'coalesce',
                ['get', 'height'],
                8,
              ],
              'fill-extrusion-base': 0,
              'fill-extrusion-opacity': 0.92,
              'fill-extrusion-vertical-gradient': true,
            },
          })
          mapInstance.addLayer({
            id: 'focus-building-outline',
            type: 'line',
            source: 'buildings',
            filter: ['==', ['get', 'focus'], true],
            paint: {
              'line-color': '#6b2e1a',
              'line-width': 3,
            },
          })
          mapInstance.addLayer({
            id: 'neighborhood-outline',
            type: 'line',
            source: 'neighborhoods',
            paint: {
              'line-color': '#bd643c',
              'line-width': 2,
              'line-dasharray': [2, 1],
            },
          })
          mapInstance.addLayer({
            id: 'weather-overlay',
            type: 'fill',
            source: 'weather-overlay',
            paint: {
              'fill-color': '#728297',
              'fill-opacity': 0,
            },
          })
          mapInstance.addLayer({
            id: 'night-overlay',
            type: 'fill',
            source: 'night-overlay',
            paint: {
              'fill-color': '#111827',
              'fill-opacity': sunAltitudeRef.current <= 0 ? 0.58 : 0,
            },
          })
          mapInstance.addLayer({
            id: 'venue-clusters',
            type: 'circle',
            source: 'venues',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': [
                'case',
                ['>', ['*', ['get', 'likely_sunny_count'], 2], ['get', 'point_count']],
                getCafeSunMarkerColor('likely-sunny'),
                ['>', ['*', ['get', 'not_sunny_count'], 2], ['get', 'point_count']],
                getCafeSunMarkerColor('not-sunny'),
                getCafeSunMarkerColor('unknown'),
              ],
              'circle-radius': [
                'step',
                ['get', 'point_count'],
                14,
                20,
                18,
                100,
                22,
              ],
              'circle-stroke-color': '#fffdf8',
              'circle-stroke-width': 2,
            },
          })
          mapInstance.addLayer({
            id: 'venue-cluster-count',
            type: 'symbol',
            source: 'venues',
            filter: ['has', 'point_count'],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-size': 11,
            },
            paint: {
              'text-color': '#fffdf8',
            },
          })
          mapInstance.addLayer({
            id: 'venue-points',
            type: 'circle',
            source: 'venues',
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': [
                'match',
                ['get', 'sun_status'],
                'likely-sunny',
                getCafeSunMarkerColor('likely-sunny'),
                'not-sunny',
                getCafeSunMarkerColor('not-sunny'),
                getCafeSunMarkerColor('unknown'),
              ],
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                11,
                3,
                17,
                7,
              ],
              'circle-stroke-color': '#fffdf8',
              'circle-stroke-width': 1.5,
            },
          })
          mapInstance.addLayer({
            id: 'selected-venue-halo',
            type: 'circle',
            source: 'selected-venue',
            paint: {
              'circle-color': [
                'match',
                ['get', 'sun_status'],
                'likely-sunny',
                getCafeSunMarkerColor('likely-sunny'),
                'not-sunny',
                getCafeSunMarkerColor('not-sunny'),
                getCafeSunMarkerColor('unknown'),
              ],
              'circle-radius': 18,
              'circle-opacity': 0.28,
              'circle-stroke-color': '#fffdf8',
              'circle-stroke-opacity': 0.9,
              'circle-stroke-width': 2,
            },
          })
          mapInstance.addLayer({
            id: 'selected-venue-ring',
            type: 'circle',
            source: 'selected-venue',
            paint: {
              'circle-color': '#ffffff',
              'circle-radius': 6,
              'circle-opacity': 0.08,
              'circle-stroke-color': [
                'match',
                ['get', 'sun_status'],
                'likely-sunny',
                getCafeSunMarkerColor('likely-sunny'),
                'not-sunny',
                getCafeSunMarkerColor('not-sunny'),
                getCafeSunMarkerColor('unknown'),
              ],
              'circle-stroke-opacity': 1,
              'circle-stroke-width': 3,
            },
          })
          setMapReady(true)

          const clearVisibleData = () => {
            clearBuildings()
            const buildingSource = mapInstance.getSource('buildings') as maplibregl.GeoJSONSource
            const shadowSource = mapInstance.getSource('shadows') as maplibregl.GeoJSONSource
            buildingSource.setData(makeBuildingsGeoJson([]) as FeatureCollection)
            shadowSource.setData(makeShadowsGeoJson(selectedDateRef.current, []) as FeatureCollection)
          }

          const loadForViewport = async () => {
            const viewport = mapInstance.getBounds()
            const shadowBufferMeters = getDynamicShadowBuffer(sunAltitudeRef.current * 180 / Math.PI)
            const requestedBounds = getViewportQueryBounds({
              west: viewport.getWest(),
              south: viewport.getSouth(),
              east: viewport.getEast(),
              north: viewport.getNorth(),
            }, regionBounds, shadowBufferMeters)

            if (!requestedBounds) {
              clearVisibleData()
              setDataStatus('outside')
              return
            }
            if (mapInstance.getZoom() < MIN_DATA_ZOOM) {
              clearVisibleData()
              setDataStatus('zoom')
              return
            }
            if (loadedBounds && boundsContain(loadedBounds, requestedBounds)) return

            buildingRequest?.abort()
            const controller = new AbortController()
            buildingRequest = controller
            const currentRequestId = ++requestId
            setDataStatus('loading')
            try {
              const tiles = getBuildingDataTiles(requestedBounds, shadowBufferMeters)
              const tileResults = await Promise.all(
                tiles.map((tile) => buildingDataCache.current.get(tile.key, tile.bounds)),
              )
              if (cancelled || controller.signal.aborted || currentRequestId !== requestId) return
              if (tileResults.some((result) => result.status === 'too-dense')) {
                clearVisibleData()
                setDataStatus('too-dense')
                return
              }

              const mergedData = mergeBuildingDataResults(tileResults)
              if (!mergedData) {
                clearVisibleData()
                setDataStatus('too-dense')
                return
              }

              buildingsRef.current = mergedData.buildings
              shadowPartsRef.current = mergedData.shadowParts
              setBuildings(mergedData.buildings)
              setShadowParts(mergedData.shadowParts)
              loadedBounds = requestedBounds
              setDataStatus('ready')
            } catch (error) {
              if (controller.signal.aborted || cancelled || currentRequestId !== requestId) return
              console.error(error)
              clearVisibleData()
              setDataStatus('error')
            }
          }

          mapInstance.on('mouseenter', 'venue-points', () => {
            mapInstance.getCanvas().style.cursor = 'pointer'
          })
          mapInstance.on('mouseleave', 'venue-points', () => {
            mapInstance.getCanvas().style.cursor = ''
          })
          mapInstance.on('click', 'venue-points', (event: MapLayerMouseEvent) => {
            const feature = event.features?.[0]
            const venue = feature ? getVenueProperties(feature) : null
            if (!feature || !venue) return
            if (!popup.current) popup.current = new maplibregl.Popup({ closeButton: false })
            const position: Position = feature.geometry.type === 'Point'
              ? feature.geometry.coordinates as Position
              : [event.lngLat.lng, event.lngLat.lat]
            focusVenue({ properties: venue, position }, mapInstance)
          })
          mapInstance.on('mouseenter', 'venue-clusters', () => {
            mapInstance.getCanvas().style.cursor = 'pointer'
          })
          mapInstance.on('mouseleave', 'venue-clusters', () => {
            mapInstance.getCanvas().style.cursor = ''
          })
          mapInstance.on('click', 'venue-clusters', async (event: MapLayerMouseEvent) => {
            const feature = event.features?.[0]
            const clusterId = Number(feature?.properties?.cluster_id)
            const venueSource = mapInstance.getSource('venues') as maplibregl.GeoJSONSource
            if (!Number.isSafeInteger(clusterId)) return
            try {
              const zoom = await venueSource.getClusterExpansionZoom(clusterId)
              if (map.current !== mapInstance) return
              mapInstance.easeTo({
                center: event.lngLat,
                zoom,
              })
            } catch (error) {
              console.error(error)
            }
          })
          mapInstance.on('click', (event) => {
            setWeatherLocation([event.lngLat.lng, event.lngLat.lat])
            const clickedVenue = mapInstance.queryRenderedFeatures(event.point, {
              layers: ['venue-points'],
            }).length > 0
            if (!clickedVenue) {
              setSelectedVenue(null)
              popup.current?.remove()
            }
          })

          mapInstance.on('moveend', () => {
            if (viewportUpdateTimer !== null) window.clearTimeout(viewportUpdateTimer)
            viewportUpdateTimer = window.setTimeout(() => {
              const bounds = mapInstance.getBounds()
              setViewportBounds({
                west: bounds.getWest(),
                south: bounds.getSouth(),
                east: bounds.getEast(),
                north: bounds.getNorth(),
              })
              void loadForViewport()
            }, 220)
          })
          reloadBuildingData.current = () => {
            void loadForViewport()
          }
          void loadForViewport()
        })
      } catch (error) {
        if (boundaryRequest.signal.aborted || cancelled) return
        console.error(error)
        setDataStatus('error')
      }
    }

    void initializeMap()
    return () => {
      cancelled = true
      boundaryRequest.abort()
      buildingRequest?.abort()
      if (viewportUpdateTimer !== null) window.clearTimeout(viewportUpdateTimer)
      if (shadowFadeFrame.current !== null) cancelAnimationFrame(shadowFadeFrame.current)
      if (selectedVenuePulseFrame.current !== null) cancelAnimationFrame(selectedVenuePulseFrame.current)
      popup.current?.remove()
      weatherMarker.current?.remove()
      weatherMarker.current = null
      nextMap?.remove()
      map.current = null
      reloadBuildingData.current = null
    }
  }, [])

  useEffect(() => {
    const currentMap = map.current
    if (!currentMap) return
    if (currentMap.getSource('buildings')) {
      const buildingSource = currentMap.getSource('buildings') as maplibregl.GeoJSONSource
      buildingSource.setData(makeBuildingsGeoJson(buildings) as FeatureCollection)
    }
    if (currentMap.getSource('shadows')) {
      const shadowSource = currentMap.getSource('shadows') as maplibregl.GeoJSONSource
      shadowSource.setData(shadowsGeoJson)
      if (shadowFadeFrame.current !== null) cancelAnimationFrame(shadowFadeFrame.current)
      if (currentMap.getLayer('building-shadows')) {
        const startedAt = performance.now()
        currentMap.setPaintProperty('building-shadows', 'fill-opacity', 0.28)
        const fadeIn = (timestamp: number) => {
          const progress = Math.max(0, Math.min(1, (timestamp - startedAt) / 280))
          const eased = 1 - Math.pow(1 - progress, 3)
          const opacity = 0.28 + eased * 0.5
          currentMap.setPaintProperty('building-shadows', 'fill-opacity', opacity)
          if (currentMap.getLayer('building-shadows-glow')) {
            currentMap.setPaintProperty('building-shadows-glow', 'line-opacity', 0.08 + eased * 0.2)
          }
          if (progress < 1) {
            shadowFadeFrame.current = requestAnimationFrame(fadeIn)
          } else {
            shadowFadeFrame.current = null
          }
        }
        shadowFadeFrame.current = requestAnimationFrame(fadeIn)
      }
    }
  }, [selectedDate, sunAltitude, buildings, shadowsGeoJson])

  useEffect(() => {
    const timeout = window.setTimeout(() => reloadBuildingData.current?.(), 280)
    return () => window.clearTimeout(timeout)
  }, [selectedDate])

  useEffect(() => {
    const currentMap = map.current
    if (!currentMap || !mapReady) return
    if (!currentMap.getLayer('buildings') || !currentMap.getLayer('buildings-3d')) return

    currentMap.setLayoutProperty('buildings', 'visibility', is3D ? 'none' : 'visible')
    currentMap.setLayoutProperty('buildings-3d', 'visibility', is3D ? 'visible' : 'none')
  }, [is3D, mapReady])

  function setToNow() {
    const now = new Date()
    setDateValue(dateToValue(now))
    setMinuteValue(now.getHours() * 60 + Math.round(now.getMinutes() / 15) * 15)
  }

  function setToNoon() {
    setMinuteValue(12 * 60)
  }

  const mapStatus = {
    'loading-boundary': 'Preparing map…',
    zoom: 'Berlin · zoom in to load building shadows',
    loading: 'Loading building data…',
    ready: `${buildings.length.toLocaleString('en')} buildings visible`,
    'too-dense': 'Zoom in for building detail',
    outside: 'Outside Berlin coverage',
    error: 'Building data unavailable',
  }[dataStatus]
  const visibleMapStatus = dataStatus === 'ready' && shadowStatus === 'loading'
    ? 'Calculating building shadows…'
    : dataStatus === 'ready' && shadowStatus === 'error'
      ? 'Shadow calculation failed'
      : mapStatus
  const isMapStatusLoading = dataStatus === 'loading-boundary' ||
    dataStatus === 'loading' ||
    (dataStatus === 'ready' && shadowStatus === 'loading')
  const weatherAtSelectedTime = getWeatherForHour(
    weatherResult?.key === weatherRequestKey ? weatherResult.forecast : [],
    dateValue,
    Math.round(minuteValue / 60),
  )
  const weatherStatus = weatherResult?.key === weatherRequestKey
    ? weatherResult.status
    : 'loading'
  const weatherSummary = weatherStatus === 'loading'
    ? 'Loading forecast…'
    : weatherStatus === 'error'
      ? 'Forecast unavailable'
      : weatherAtSelectedTime
        ? `${weatherAtSelectedTime.cloudCover ?? '—'}% cloud · ${weatherAtSelectedTime.directRadiation === null ? '—' : Math.round(weatherAtSelectedTime.directRadiation)} W/m² direct${weatherAtSelectedTime.precipitation !== null && weatherAtSelectedTime.precipitation >= 0.1 ? ` · ${weatherAtSelectedTime.precipitation.toFixed(1)} mm rain` : ''}`
        : 'No forecast for this date'
  const weatherHeaderSummary = weatherStatus === 'loading'
    ? 'Loading…'
    : weatherStatus === 'error'
      ? 'Unavailable'
      : weatherAtSelectedTime
        ? `${weatherAtSelectedTime.cloudCover ?? '—'}% cloud${weatherAtSelectedTime.precipitation !== null && weatherAtSelectedTime.precipitation >= 0.1 ? ` · ${weatherAtSelectedTime.precipitation.toFixed(1)} mm rain` : ''}`
        : 'No forecast'
  const weatherOverlay = getWeatherOverlay(
    weatherStatus === 'ready' ? weatherAtSelectedTime : null,
  )
  const venuesWithSunStatus = useMemo<VenueSunCollection>(() => ({
    type: 'FeatureCollection',
    features: activeVenues.features.map((venue) => {
      const position = venue.geometry.coordinates as Position
      const isVisible = viewportBounds !== null && positionInBounds(position, viewportBounds)
      const estimate = getNearbyCafeSunEstimate(
        position,
        isVisible && dataStatus === 'ready' ? buildingFootprintLookup : null,
        isVisible && dataStatus === 'ready' ? shadowLookup : null,
        weatherStatus === 'ready' ? weatherAtSelectedTime : null,
        sunAltitude > 0,
      )
      return {
        ...venue,
        properties: { ...venue.properties, sun_status: estimate.status },
      }
    }),
  }), [
    activeVenues,
    dataStatus,
    buildingFootprintLookup,
    shadowLookup,
    sunAltitude,
    viewportBounds,
    weatherAtSelectedTime,
    weatherStatus,
  ])
  const visibleVenuesWithSunStatus = useMemo(
    () => venueType === 'cafe'
      ? filterCafes(venuesWithSunStatus, outdoorSeatingOnly)
      : filterRestaurants(venuesWithSunStatus, outdoorSeatingOnly),
    [outdoorSeatingOnly, venueType, venuesWithSunStatus],
  )
  const selectedVenueInsideBuilding = selectedVenue &&
    viewportBounds &&
    positionInBounds(selectedVenue.position, viewportBounds) &&
    dataStatus === 'ready' &&
    buildingFootprintLookup
    ? buildingFootprintLookup(selectedVenue.position)
    : null
  const selectedVenueShadow = selectedVenue &&
    selectedVenueInsideBuilding === false &&
    dataStatus === 'ready' &&
    shadowLookup
    ? shadowLookup(selectedVenue.position)
    : null
  const selectedVenueEstimate = selectedVenue
    ? getNearbyCafeSunEstimate(
      selectedVenue.position,
      selectedVenueInsideBuilding === null ? null : buildingFootprintLookup,
      selectedVenueInsideBuilding === null ? null : shadowLookup,
      weatherStatus === 'ready' ? weatherAtSelectedTime : null,
      sunAltitude > 0,
    )
    : null
  const selectedVenueStatus = selectedVenueEstimate?.status ?? 'unknown'
  const selectedVenueSampledNearby = selectedVenueEstimate?.sampledNearby ?? 0

  useEffect(() => {
    const venueSource = map.current?.getSource('venues') as maplibregl.GeoJSONSource | undefined
    venueSource?.setData(visibleVenuesWithSunStatus)
  }, [visibleVenuesWithSunStatus, mapReady])

  useEffect(() => {
    if (!selectedVenue || !popup.current || !map.current) return
    const currentMap = map.current
    const selectedSource = currentMap.getSource('selected-venue') as maplibregl.GeoJSONSource | undefined
    selectedSource?.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { sun_status: selectedVenueStatus },
        geometry: {
          type: 'Point',
          coordinates: selectedVenue.position,
        },
      }],
    })
    popup.current
      .setLngLat(selectedVenue.position)
      .setDOMContent(makeVenuePopupContent(
        selectedVenue.properties,
        selectedVenue.position,
        selectedVenueStatus,
      ))
      .addTo(map.current)
  }, [
    selectedVenue,
    selectedVenueInsideBuilding,
    selectedVenueShadow,
    selectedVenueStatus,
    selectedVenueSampledNearby,
    sunAltitude,
    weatherAtSelectedTime,
    weatherStatus,
  ])

  useEffect(() => {
    const currentMap = map.current
    if (selectedVenuePulseFrame.current !== null) {
      cancelAnimationFrame(selectedVenuePulseFrame.current)
      selectedVenuePulseFrame.current = null
    }
    if (!selectedVenue) {
      const selectedSource = currentMap?.getSource('selected-venue') as maplibregl.GeoJSONSource | undefined
      selectedSource?.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    if (!currentMap?.getLayer('selected-venue-halo')) return
    const startedAt = performance.now()
    const pulse = (timestamp: number) => {
      const phase = ((timestamp - startedAt) / 1100) * Math.PI * 2
      const pulseAmount = (Math.sin(phase) + 1) / 2
      currentMap.setPaintProperty('selected-venue-halo', 'circle-radius', 14 + pulseAmount * 12)
      currentMap.setPaintProperty('selected-venue-halo', 'circle-opacity', 0.16 + pulseAmount * 0.22)
      selectedVenuePulseFrame.current = requestAnimationFrame(pulse)
    }
    selectedVenuePulseFrame.current = requestAnimationFrame(pulse)
    return () => {
      if (selectedVenuePulseFrame.current !== null) {
        cancelAnimationFrame(selectedVenuePulseFrame.current)
        selectedVenuePulseFrame.current = null
      }
    }
  }, [selectedVenue])

  useEffect(() => {
    const currentMap = map.current
    if (!currentMap?.getLayer('weather-overlay')) return
    currentMap.setPaintProperty('weather-overlay', 'fill-color', weatherOverlay.color)
    currentMap.setPaintProperty('weather-overlay', 'fill-opacity', weatherOverlay.opacity)
  }, [mapReady, weatherOverlay.color, weatherOverlay.opacity])

  useEffect(() => {
    const currentMap = map.current
    if (!currentMap || !mapReady) return

    currentMap.setSky({
      'sky-color': dayNightTheme.skyColor,
      'horizon-color': dayNightTheme.horizonColor,
      'fog-color': dayNightTheme.fogColor,
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.75,
      'sky-color-transition': { duration: 650, delay: 0 },
      'horizon-color-transition': { duration: 650, delay: 0 },
      'fog-color-transition': { duration: 650, delay: 0 },
    })
    currentMap.setLight({
      anchor: 'map',
      position: [1.15, dayNightTheme.lightAzimuth, dayNightTheme.lightPolarAngle],
      color: dayNightTheme.lightColor,
      intensity: dayNightTheme.lightIntensity,
      'position-transition': { duration: 650, delay: 0 },
      'color-transition': { duration: 650, delay: 0 },
      'intensity-transition': { duration: 650, delay: 0 },
    })

    const buildingFill: ['case', ['boolean', ['get', 'focus'], false], string, string] = [
      'case',
      ['boolean', ['get', 'focus'], false],
      dayNightTheme.focusBuildingColor,
      dayNightTheme.buildingColor,
    ]
    currentMap.setPaintProperty('buildings', 'fill-color', buildingFill)
    currentMap.setPaintProperty('buildings-3d', 'fill-extrusion-color', buildingFill)
    currentMap.setPaintProperty('building-shadows', 'fill-color', dayNightTheme.shadowColor)
    currentMap.setPaintProperty('building-shadows-glow', 'line-color', dayNightTheme.horizonColor)
    currentMap.setPaintProperty('night-overlay', 'fill-color', dayNightTheme.skyColor)
    currentMap.setPaintProperty('night-overlay', 'fill-opacity', dayNightTheme.nightOverlayOpacity)
  }, [dayNightTheme, mapReady])

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>Sunny</h1>
          <p
            className={`map-status${isMapStatusLoading ? ' is-loading' : ''}`}
            aria-live="polite"
            aria-busy={isMapStatusLoading}
          >
            <span>{visibleMapStatus}</span>
          </p>
        </div>
        <div className="header-filters">
        <label className="venue-type-filter">
          <span>Show</span>
          <select
            aria-label="Venue type"
            value={venueType}
            onChange={(event) => {
              const nextVenueType = event.currentTarget.value
              if (nextVenueType !== 'cafe' && nextVenueType !== 'restaurant') return
              setVenueType(nextVenueType)
              setSelectedVenue(null)
              popup.current?.remove()
            }}
          >
            <option value="cafe">Cafés</option>
            <option value="restaurant">Restaurants</option>
          </select>
        </label>
        <label className="outdoor-seating-filter" title="Only confirmed outdoor seating">
          <input
            type="checkbox"
            checked={outdoorSeatingOnly}
            onChange={(event) => setOutdoorSeatingOnly(event.target.checked)}
          />
          <span className="outdoor-filter-full">Only confirmed outdoor seating</span>
          <span className="outdoor-filter-short">Outdoor only</span>
        </label>
        </div>
        <div className="header-sun-weather">
          <div
            className="sun-indicator"
            role="img"
            aria-label={`Sun path at ${formatTime(selectedDate)}`}
          >
            <svg className="sun-plot" viewBox="0 0 280 72" aria-hidden="true">
              <path
                className="sun-trajectory"
                d={`M ${sunriseX} ${horizonY} Q ${(sunriseX + sunsetX) / 2} ${arcControlY} ${sunsetX} ${horizonY}`}
              />
              <line className="sun-horizon" x1="10" y1={horizonY} x2="270" y2={horizonY} />
              <line className="sun-height" x1={sunX} y1={horizonY} x2={sunX} y2={sunY} />
              <g
                className="sun-marker"
                style={{ transform: `translate(${sunX}px, ${sunY}px)` }}
              >
                <path d="M0 -12v4 M0 8v4 M-12 0h4 M8 0h4 M-8.5 -8.5l3 3 M5.5 5.5l3 3 M8.5 -8.5l-3 3 M-5.5 5.5l-3 3" />
                <circle r="6" />
              </g>
            </svg>
          </div>
          <div
            className="weather-header-pill"
            title={weatherSummary}
            aria-label={`Weather at ${formatTime(selectedDate)}: ${weatherSummary}`}
            aria-live="polite"
          >
            <span className={`weather-header-dot ${weatherStatus}`} aria-hidden="true" />
            <span>{weatherHeaderSummary}</span>
          </div>
        </div>
        <div className="status-pill">
          <span className={sunAltitude > 0 ? 'status-dot' : 'status-dot night'} />
          {sunAltitude > 0 ? 'Sun above horizon' : 'Sun below horizon'}
        </div>
      </header>

      <section className="map-wrap" aria-label="Berlin shadow map">
        <div ref={mapContainer} className="map" />
        <div
          className={`sun-ray-overlay${sunAltitude > 0 ? ' is-visible' : ''}`}
          style={{ left: `${sunMapLeft}%`, top: `${sunMapTop}%` }}
          aria-hidden="true"
        >
          <span className="sun-ray-glow" />
          <span className="sun-core" />
        </div>
        <button
          type="button"
          className="view-mode-button"
          aria-label={is3D ? 'Switch to 2D map view' : 'Switch to 3D map view'}
          aria-pressed={is3D}
          onClick={toggle3DView}
        >
          <span className="view-mode-icon" aria-hidden="true">{is3D ? '3D' : '2D'}</span>
          {is3D ? '3D view' : '2D view'}
        </button>
        <div className="camera-presets" aria-label="Camera presets">
          <button type="button" onClick={goToOverview} disabled={!mapReady}>
            Overview
          </button>
          <button type="button" onClick={goToBuildingView} disabled={!mapReady}>
            Building view
          </button>
          {canReturnToCamera && (
            <button type="button" className="camera-return" onClick={returnToSavedCamera}>
              Back
            </button>
          )}
        </div>

        <button
          type="button"
          className="map-info-button"
          aria-label={showMapInfo ? 'Close map information' : 'Show map information'}
          aria-expanded={showMapInfo}
          aria-controls="map-information"
          onClick={() => setShowMapInfo((isOpen) => !isOpen)}
        >
          <span aria-hidden="true">{showMapInfo ? '×' : 'i'}</span>
        </button>
        {showMapInfo && (
          <aside className="map-info-panel" id="map-information" aria-label="Map information">
            <h2>Map information</h2>
            <div className="info-legend">
              <p><i className="info-swatch sunny" /> Probably sunny</p>
              <p><i className="info-swatch unknown" /> Unknown</p>
              <p><i className="info-swatch shaded" /> Not sunny / shade</p>
            </div>
            <p className="info-venue-count">
              {visibleVenues.features.length.toLocaleString('en')} {venueType === 'cafe' ? 'cafés' : 'restaurants'}
              {' · '}clusters use the majority (otherwise unknown)
            </p>
            <div className="info-weather" aria-live="polite">
              <strong>Weather at pin</strong>
              <span>{weatherSummary}</span>
              <small>Click the map to move the pin · nearest hour · Open-Meteo</small>
              <small>
                <i
                  className="weather-swatch"
                  style={{ backgroundColor: weatherOverlay.color, opacity: weatherOverlay.opacity }}
                  aria-hidden="true"
                />
                Map tint shows cloud/rain; dark areas are building shadows
              </small>
            </div>
            <div className="info-details">
              <span>3D extrusions from measured height sections</span>
              <span>Regional cloud forecast · no trees or roof detail</span>
              <span>Official Berlin WFS · shadow buffer adapts to sun height (250–2,000 m)</span>
            </div>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              © OpenStreetMap contributors · ODbL
            </a>
          </aside>
        )}

        <div className="control-card">
          <div className="control-row">
            <DatePicker value={dateValue} onChange={setDateValue} />
            <label>
              <span>Time · {formatTime(selectedDate)}</span>
              <input
                type="range"
                min="300"
                max="1320"
                step="15"
                value={minuteValue}
                onChange={(event) => setMinuteValue(Number(event.target.value))}
              />
            </label>
          </div>
          <div className="preset-row">
            <button type="button" onClick={setToNow}>Now</button>
            <button type="button" onClick={setToNoon}>Noon</button>
          </div>
        </div>
      </section>
    </main>
  )
}

export default App
