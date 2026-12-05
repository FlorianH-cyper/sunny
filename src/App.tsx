import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { type MapLayerMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import * as SunCalc from 'suncalc'
import type { FeatureCollection } from 'geojson'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import {
  makeShadowsGeoJson,
  MAP_FOCUS,
  type Position,
} from './shadows'
import {
  boundsContain,
  fetchBerlinBuildingData,
  getGeoJsonBounds,
  getViewportQueryBounds,
  MAX_WFS_FEATURES,
  MIN_DATA_ZOOM,
  type Bounds,
  type Building,
  type ShadowPart,
} from './berlinData'
import './App.css'

maplibregl.setWorkerUrl(mapLibreWorkerUrl)

const MAP_INITIAL_CENTER: Position = [13.403013, 52.525395]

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

function getBuildingFromFeature(
  feature: maplibregl.MapGeoJSONFeature,
  buildings: Building[],
): Building | undefined {
  const featureId = feature.properties?.id ?? feature.id
  const building = buildings.find((item) => item.id === String(featureId))
  if (building) return building

  if (feature.geometry.type !== 'Polygon') return undefined
  const polygon = feature.geometry.coordinates[0]?.map(
    ([longitude, latitude]) => [longitude, latitude] as Position,
  )
  const height = Number(feature.properties?.height)
  if (!featureId || !polygon || polygon.length < 3) return undefined

  return {
    id: String(featureId),
    name: String(feature.properties?.name ?? 'Berliner Gebäude'),
    height: Number.isFinite(height) ? height : null,
    heightRange: Number.isFinite(height) ? [height, height] : null,
    heightPartCount: Number(feature.properties?.heightPartCount ?? 0),
    focus: Boolean(feature.properties?.focus),
    polygon,
    holes: feature.geometry.coordinates.slice(1).map((ring) =>
      ring.map(([longitude, latitude]) => [longitude, latitude] as Position),
    ),
  }
}

function getHeightDescription(building: Building) {
  if (!building.heightRange) return 'Keine passende amtliche Höhe verfügbar'
  const [minimum, maximum] = building.heightRange
  const format = (height: number) => new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(height)
  if (minimum === maximum) return `${format(maximum)} m Gebäudehöhe`
  return `${format(minimum)}–${format(maximum)} m auf ${building.heightPartCount} gemessenen Teilflächen`
}

function makeBuildingPopupContent(building: Building) {
  const content = document.createElement('div')
  content.style.pointerEvents = 'none'

  const name = document.createElement('strong')
  name.textContent = building.name
  const height = document.createElement('div')
  height.textContent = getHeightDescription(building)

  content.append(name, height)
  return content
}

function formatTime(date: Date) {
  return new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date)
}

function App() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const popup = useRef<maplibregl.Popup | null>(null)
  const hoverPopup = useRef<maplibregl.Popup | null>(null)
  const [dateValue, setDateValue] = useState(() => new Date().toISOString().slice(0, 10))
  const [minuteValue, setMinuteValue] = useState(12 * 60)
  const [selectedBuilding, setSelectedBuilding] = useState<Building | null>(null)
  const [buildings, setBuildings] = useState<Building[]>([])
  const [shadowParts, setShadowParts] = useState<ShadowPart[]>([])
  const [dataStatus, setDataStatus] = useState<
    'loading-boundary' | 'zoom' | 'loading' | 'ready' | 'too-dense' | 'outside' | 'error'
  >('loading-boundary')
  const [dataMessage, setDataMessage] = useState('Loading official neighborhood boundaries.')
  const buildingsRef = useRef<Building[]>([])
  const shadowPartsRef = useRef<ShadowPart[]>([])

  useEffect(() => {
    buildingsRef.current = buildings
  }, [buildings])

  const selectedDate = useMemo(() => {
    const [year, month, day] = dateValue.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    date.setHours(Math.floor(minuteValue / 60), minuteValue % 60, 0, 0)
    return date
  }, [dateValue, minuteValue])
  const selectedDateRef = useRef(selectedDate)

  useEffect(() => {
    selectedDateRef.current = selectedDate
  }, [selectedDate])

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

  useEffect(() => {
    if (!mapContainer.current || map.current) return

    let cancelled = false
    let nextMap: maplibregl.Map | null = null
    let buildingRequest: AbortController | null = null
    let loadedBounds: Bounds | null = null
    let requestId = 0
    const boundaryRequest = new AbortController()

    const clearBuildings = () => {
      buildingRequest?.abort()
      requestId += 1
      loadedBounds = null
      buildingsRef.current = []
      shadowPartsRef.current = []
      setBuildings([])
      setShadowParts([])
      setSelectedBuilding(null)
    }

    const initializeMap = async () => {
      try {
        const boundaryResponse = await fetch('/data/berlin-neighborhoods.geojson', {
          signal: boundaryRequest.signal,
        })
        if (!boundaryResponse.ok) {
          throw new Error(`Ortsteil boundaries could not be loaded (${boundaryResponse.status})`)
        }
        const neighborhoods = await boundaryResponse.json() as FeatureCollection
        const regionBounds = getGeoJsonBounds(neighborhoods)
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
                attribution: '&copy; OpenStreetMap-Mitwirkende',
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
          minZoom: 11,
          maxZoom: 18,
        })
        nextMap = mapInstance
        map.current = mapInstance
        mapInstance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
        mapInstance.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')

        mapInstance.on('load', () => {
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
            data: makeShadowsGeoJson(selectedDateRef.current, shadowPartsRef.current) as FeatureCollection,
          })
          mapInstance.addSource('night-overlay', {
            type: 'geojson',
            data: makeNightOverlayGeoJson(regionBounds),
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
              'fill-opacity': 1,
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
            id: 'buildings-hover',
            type: 'line',
            source: 'buildings',
            paint: {
              'line-color': '#ffffff',
              'line-width': 2,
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

          const clearVisibleData = () => {
            clearBuildings()
            const buildingSource = mapInstance.getSource('buildings') as maplibregl.GeoJSONSource
            const shadowSource = mapInstance.getSource('shadows') as maplibregl.GeoJSONSource
            buildingSource.setData(makeBuildingsGeoJson([]) as FeatureCollection)
            shadowSource.setData(makeShadowsGeoJson(selectedDateRef.current, []) as FeatureCollection)
          }

          const loadForViewport = async () => {
            const viewport = mapInstance.getBounds()
            const requestedBounds = getViewportQueryBounds({
              west: viewport.getWest(),
              south: viewport.getSouth(),
              east: viewport.getEast(),
              north: viewport.getNorth(),
            }, regionBounds)

            if (!requestedBounds) {
              clearVisibleData()
              setDataStatus('outside')
              setDataMessage('The building layer covers Mitte and Prenzlauer Berg, plus a small shadow context.')
              return
            }
            if (mapInstance.getZoom() < MIN_DATA_ZOOM) {
              clearVisibleData()
              setDataStatus('zoom')
              setDataMessage('Zoom in to load building footprints and calculate their shadows.')
              return
            }
            if (loadedBounds && boundsContain(loadedBounds, requestedBounds)) return

            buildingRequest?.abort()
            const controller = new AbortController()
            buildingRequest = controller
            const currentRequestId = ++requestId
            setDataStatus('loading')
            setDataMessage('Loading official building footprints and height sections.')
            try {
              const result = await fetchBerlinBuildingData(requestedBounds, controller.signal)
              if (cancelled || controller.signal.aborted || currentRequestId !== requestId) return
              if (result.status === 'too-dense') {
                clearVisibleData()
                setDataStatus('too-dense')
                setDataMessage(
                  `This view contains more than ${new Intl.NumberFormat('en').format(MAX_WFS_FEATURES)} records. Zoom in to load the buildings reliably.`,
                )
                return
              }

              buildingsRef.current = result.data.buildings
              shadowPartsRef.current = result.data.shadowParts
              setBuildings(result.data.buildings)
              setShadowParts(result.data.shadowParts)
              setSelectedBuilding(result.data.buildings.find((building) => building.focus) ?? null)
              loadedBounds = requestedBounds
              setDataStatus('ready')
              setDataMessage(
                `${result.data.buildings.length.toLocaleString('en')} footprints and ${result.data.shadowParts.length.toLocaleString('en')} measured height sections loaded.`,
              )
            } catch (error) {
              if (controller.signal.aborted || cancelled || currentRequestId !== requestId) return
              console.error(error)
              clearVisibleData()
              setDataStatus('error')
              setDataMessage('Berlin building data could not be loaded. Please try moving the map again.')
            }
          }

          mapInstance.on('mousemove', 'buildings', (event: MapLayerMouseEvent) => {
            mapInstance.getCanvas().style.cursor = 'pointer'
            const feature = event.features?.[0]
            if (!feature) return
            const building = getBuildingFromFeature(feature, buildingsRef.current)
            if (!building) return
            setSelectedBuilding(building)
            if (!hoverPopup.current) {
              hoverPopup.current = new maplibregl.Popup({
                closeButton: false,
                closeOnClick: false,
                offset: 12,
              })
            }
            hoverPopup.current
              .setLngLat(event.lngLat)
              .setDOMContent(makeBuildingPopupContent(building))
              .addTo(mapInstance)
          })
          mapInstance.on('mouseleave', 'buildings', () => {
            mapInstance.getCanvas().style.cursor = ''
            hoverPopup.current?.remove()
          })
          mapInstance.on('click', 'buildings', (event: MapLayerMouseEvent) => {
            const feature = event.features?.[0]
            if (!feature) return
            const building = getBuildingFromFeature(feature, buildingsRef.current)
            if (!building) return
            setSelectedBuilding(building)

            if (!popup.current) popup.current = new maplibregl.Popup({ closeButton: false })
            popup.current
              .setLngLat(event.lngLat)
              .setDOMContent(makeBuildingPopupContent(building))
              .addTo(mapInstance)
          })

          mapInstance.on('moveend', () => {
            void loadForViewport()
          })
          void loadForViewport()
        })
      } catch (error) {
        if (boundaryRequest.signal.aborted || cancelled) return
        console.error(error)
        setDataStatus('error')
        setDataMessage('Official neighborhood boundaries could not be loaded.')
      }
    }

    void initializeMap()
    return () => {
      cancelled = true
      boundaryRequest.abort()
      buildingRequest?.abort()
      popup.current?.remove()
      hoverPopup.current?.remove()
      nextMap?.remove()
      map.current = null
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
      shadowSource.setData(makeShadowsGeoJson(selectedDate, shadowParts) as FeatureCollection)
    }
    if (currentMap.getLayer('night-overlay')) {
      currentMap.setPaintProperty('night-overlay', 'fill-opacity', sunAltitude <= 0 ? 0.58 : 0)
    }
  }, [selectedDate, sunAltitude, buildings, shadowParts])

  function setToNow() {
    const now = new Date()
    setDateValue(now.toISOString().slice(0, 10))
    setMinuteValue(now.getHours() * 60 + Math.round(now.getMinutes() / 15) * 15)
  }

  function setToNoon() {
    setMinuteValue(12 * 60)
  }

  const hourOptions = useMemo(
    () => Array.from({ length: 69 }, (_, index) => 300 + index * 15),
    [],
  )
  const dataHeading = {
    'loading-boundary': 'Preparing map coverage',
    zoom: 'Mitte & Prenzlauer Berg',
    loading: 'Loading building data',
    ready: `${buildings.length.toLocaleString('en')} buildings visible`,
    'too-dense': 'Zoom in for building detail',
    outside: 'Outside the selected area',
    error: 'Building data unavailable',
  }[dataStatus]

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Berlin shadow prototype</p>
          <h1>Sunny</h1>
        </div>
        <div
          className="sun-indicator"
          role="img"
          aria-label={`Sun altitude ${sunAltitude.toFixed(1)} degrees at ${formatTime(selectedDate)}`}
        >
          <svg className="sun-plot" viewBox="0 0 280 72" aria-hidden="true">
            <path
              className="sun-trajectory"
              d={`M ${sunriseX} ${horizonY} Q ${(sunriseX + sunsetX) / 2} ${arcControlY} ${sunsetX} ${horizonY}`}
            />
            <line className="sun-horizon" x1="10" y1={horizonY} x2="270" y2={horizonY} />
            <line className="sun-height" x1={sunX} y1={horizonY} x2={sunX} y2={sunY} />
            <g className="sun-marker" transform={`translate(${sunX} ${sunY})`}>
              <path d="M0 -12v4 M0 8v4 M-12 0h4 M8 0h4 M-8.5 -8.5l3 3 M5.5 5.5l3 3 M8.5 -8.5l-3 3 M-5.5 5.5l-3 3" />
              <circle r="6" />
            </g>
          </svg>
          <div className="sun-readout">
            <strong>{sunAltitude.toFixed(1)}°</strong>
            <span>sun height</span>
          </div>
        </div>
        <div className="status-pill">
          <span className={sunAltitude > 0 ? 'status-dot' : 'status-dot night'} />
          {sunAltitude > 0 ? 'Sun above horizon' : 'Sun below horizon'}
        </div>
      </header>

      <section className="map-wrap" aria-label="Berlin shadow map">
        <div ref={mapContainer} className="map" />

        <aside className="info-card" aria-live="polite">
          <p className="info-label">{selectedBuilding ? 'Selected building' : 'Map coverage'}</p>
          {selectedBuilding ? (
            <>
              <h2>{selectedBuilding.name}</h2>
              <p><strong>{getHeightDescription(selectedBuilding)}</strong></p>
            </>
          ) : (
            <>
              <h2>{dataHeading}</h2>
              <p>{dataMessage}</p>
            </>
          )}
        </aside>

        <div className="control-card">
          <div className="control-row">
            <label>
              Date
              <input type="date" value={dateValue} onChange={(event) => setDateValue(event.target.value)} />
            </label>
            <label>
              Time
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
          <div className="time-summary">
            <strong>{formatDate(selectedDate)} · {formatTime(selectedDate)}</strong>
            <div className="sun-values">
              <span>Altitude {sunAltitude.toFixed(1)}°</span>
              <span>Azimuth {sunAzimuth.toFixed(0)}°</span>
            </div>
          </div>
          <div className="preset-row">
            <button type="button" onClick={setToNow}>Now</button>
            <button type="button" onClick={setToNoon}>Noon</button>
            <div className="hour-ticks" aria-hidden="true">
              {[300, 480, 660, 840, 1020, 1200, 1320].map((minute) => (
                <span key={minute}>
                  {Math.floor(minute / 60)}:00
                </span>
              ))}
            </div>
            <datalist id="hour-options">
              {hourOptions.map((minute) => (
                <option key={minute} value={minute} />
              ))}
            </datalist>
          </div>
        </div>
      </section>

      <footer>
        <span>2D extrusions from measured height sections</span>
        <span>No terrain, clouds, trees, or roof detail</span>
        <span>Official Berlin WFS · shadows use a 250 m data buffer</span>
      </footer>
    </main>
  )
}

export default App
