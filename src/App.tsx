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
import './App.css'

maplibregl.setWorkerUrl(mapLibreWorkerUrl)

const MAP_INITIAL_CENTER: Position = [13.403013, 52.525395]
type OutdoorSeating = 'yes' | 'no' | 'unknown'
type CafeProperties = {
  osm_type: string
  osm_id: number
  name: string
  outdoor_seating: OutdoorSeating
  address: string
  cuisine: string
  opening_hours: string
  website: string
}
type CafeCollection = FeatureCollection<Point, CafeProperties>
const EMPTY_CAFES: CafeCollection = { type: 'FeatureCollection', features: [] }

function filterCafes(cafes: CafeCollection, outdoorOnly: boolean): CafeCollection {
  return outdoorOnly
    ? {
      type: 'FeatureCollection',
      features: cafes.features.filter((cafe) => cafe.properties.outdoor_seating === 'yes'),
    }
    : cafes
}

function getCafeProperties(feature: maplibregl.MapGeoJSONFeature): CafeProperties | null {
  const properties = feature.properties
  const osmType = String(properties?.osm_type ?? '')
  const osmId = Number(properties?.osm_id)
  const outdoorSeating = String(properties?.outdoor_seating ?? '')
  if (
    !['node', 'way', 'relation'].includes(osmType) ||
    !Number.isSafeInteger(osmId) ||
    !['yes', 'no', 'unknown'].includes(outdoorSeating)
  ) return null
  const seating: OutdoorSeating = outdoorSeating === 'yes'
    ? 'yes'
    : outdoorSeating === 'no'
      ? 'no'
      : 'unknown'

  return {
    osm_type: osmType,
    osm_id: osmId,
    name: String(properties?.name ?? 'Unnamed café'),
    outdoor_seating: seating,
    address: String(properties?.address ?? ''),
    cuisine: String(properties?.cuisine ?? ''),
    opening_hours: String(properties?.opening_hours ?? ''),
    website: String(properties?.website ?? ''),
  }
}

function makeCafePopupContent(cafe: CafeProperties) {
  const content = document.createElement('div')
  const name = document.createElement('strong')
  name.textContent = cafe.name
  const seating = document.createElement('div')
  seating.textContent = cafe.outdoor_seating === 'yes'
    ? 'Outdoor seating mapped'
    : cafe.outdoor_seating === 'no'
      ? 'No outdoor seating mapped'
      : 'Outdoor seating not specified'
  content.append(name, seating)

  if (cafe.address) {
    const address = document.createElement('div')
    address.textContent = cafe.address
    content.append(address)
  }
  if (cafe.cuisine) {
    const cuisine = document.createElement('div')
    cuisine.textContent = `Cuisine: ${cafe.cuisine}`
    content.append(cuisine)
  }
  if (cafe.opening_hours) {
    const openingHours = document.createElement('div')
    openingHours.textContent = `Hours: ${cafe.opening_hours}`
    content.append(openingHours)
  }

  const osmLink = document.createElement('a')
  osmLink.href = `https://www.openstreetmap.org/${cafe.osm_type}/${cafe.osm_id}`
  osmLink.target = '_blank'
  osmLink.rel = 'noopener noreferrer'
  osmLink.textContent = 'View OpenStreetMap entry'
  content.append(osmLink)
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
  const weatherMarker = useRef<maplibregl.Marker | null>(null)
  const [dateValue, setDateValue] = useState(() => new Date().toISOString().slice(0, 10))
  const [minuteValue, setMinuteValue] = useState(12 * 60)
  const [weatherLocation, setWeatherLocation] = useState<Position>(MAP_INITIAL_CENTER)
  const [mapReady, setMapReady] = useState(false)
  const [cafes, setCafes] = useState<CafeCollection>(EMPTY_CAFES)
  const [outdoorSeatingOnly, setOutdoorSeatingOnly] = useState(true)
  const [weatherResult, setWeatherResult] = useState<{
    key: string
    status: 'ready' | 'error'
    forecast: HourlyWeather[]
  } | null>(null)
  const [selectedBuilding, setSelectedBuilding] = useState<Building | null>(null)
  const [buildings, setBuildings] = useState<Building[]>([])
  const [shadowParts, setShadowParts] = useState<ShadowPart[]>([])
  const [dataStatus, setDataStatus] = useState<
    'loading-boundary' | 'zoom' | 'loading' | 'ready' | 'too-dense' | 'outside' | 'error'
  >('loading-boundary')
  const buildingsRef = useRef<Building[]>([])
  const shadowPartsRef = useRef<ShadowPart[]>([])
  const buildingDataCache = useRef(new BuildingDataCache())
  const reloadBuildingData = useRef<(() => void) | null>(null)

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
  const weatherRequest = useMemo(() => ({
    latitude: weatherLocation[1],
    longitude: weatherLocation[0],
  }), [weatherLocation])
  const weatherRequestKey = `${weatherRequest.latitude},${weatherRequest.longitude}`
  const visibleCafes = useMemo(
    () => filterCafes(cafes, outdoorSeatingOnly),
    [cafes, outdoorSeatingOnly],
  )

  useEffect(() => {
    selectedDateRef.current = selectedDate
  }, [selectedDate])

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
      buildingDataCache.current.abortAll()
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
        const [boundaryResponse, cafesResponse] = await Promise.all([
          fetch('/data/berlin-neighborhoods.geojson', { signal: boundaryRequest.signal }),
          fetch('/data/berlin-cafes.geojson', { signal: boundaryRequest.signal }),
        ])
        if (!boundaryResponse.ok) {
          throw new Error(`Ortsteil boundaries could not be loaded (${boundaryResponse.status})`)
        }
        if (!cafesResponse.ok) {
          throw new Error(`OpenStreetMap café data could not be loaded (${cafesResponse.status})`)
        }
        const neighborhoods = await boundaryResponse.json() as FeatureCollection
        const regionBounds = getGeoJsonBounds(neighborhoods)
        const cafeData = await cafesResponse.json() as CafeCollection
        setCafes(cafeData)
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
            data: makeShadowsGeoJson(selectedDateRef.current, shadowPartsRef.current) as FeatureCollection,
          })
          mapInstance.addSource('night-overlay', {
            type: 'geojson',
            data: makeNightOverlayGeoJson(regionBounds),
          })
          mapInstance.addSource('weather-overlay', {
            type: 'geojson',
            data: makeNightOverlayGeoJson(regionBounds),
          })
          mapInstance.addSource('cafes', {
            type: 'geojson',
            data: filterCafes(cafeData, true),
            cluster: true,
            clusterMaxZoom: 14,
            clusterRadius: 42,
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
            id: 'cafe-clusters',
            type: 'circle',
            source: 'cafes',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': '#b86d42',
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
            id: 'cafe-cluster-count',
            type: 'symbol',
            source: 'cafes',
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
            id: 'cafe-points',
            type: 'circle',
            source: 'cafes',
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': [
                'match',
                ['get', 'outdoor_seating'],
                'yes',
                '#478b58',
                'no',
                '#8a8175',
                '#c19147',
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
              setSelectedBuilding(mergedData.buildings.find((building) => building.focus) ?? null)
              loadedBounds = requestedBounds
              setDataStatus('ready')
            } catch (error) {
              if (controller.signal.aborted || cancelled || currentRequestId !== requestId) return
              console.error(error)
              clearVisibleData()
              setDataStatus('error')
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
          mapInstance.on('mouseenter', 'cafe-points', () => {
            mapInstance.getCanvas().style.cursor = 'pointer'
          })
          mapInstance.on('mouseleave', 'cafe-points', () => {
            mapInstance.getCanvas().style.cursor = ''
          })
          mapInstance.on('click', 'cafe-points', (event: MapLayerMouseEvent) => {
            const feature = event.features?.[0]
            const cafe = feature ? getCafeProperties(feature) : null
            if (!feature || !cafe) return
            if (!popup.current) popup.current = new maplibregl.Popup({ closeButton: false })
            popup.current
              .setLngLat(event.lngLat)
              .setDOMContent(makeCafePopupContent(cafe))
              .addTo(mapInstance)
          })
          mapInstance.on('mouseenter', 'cafe-clusters', () => {
            mapInstance.getCanvas().style.cursor = 'pointer'
          })
          mapInstance.on('mouseleave', 'cafe-clusters', () => {
            mapInstance.getCanvas().style.cursor = ''
          })
          mapInstance.on('click', 'cafe-clusters', async (event: MapLayerMouseEvent) => {
            const feature = event.features?.[0]
            const clusterId = Number(feature?.properties?.cluster_id)
            const cafeSource = mapInstance.getSource('cafes') as maplibregl.GeoJSONSource
            if (!Number.isSafeInteger(clusterId)) return
            try {
              const zoom = await cafeSource.getClusterExpansionZoom(clusterId)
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
          })

          mapInstance.on('moveend', () => {
            void loadForViewport()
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
      popup.current?.remove()
      hoverPopup.current?.remove()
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
      shadowSource.setData(makeShadowsGeoJson(selectedDate, shadowParts) as FeatureCollection)
    }
    if (currentMap.getLayer('night-overlay')) {
      currentMap.setPaintProperty('night-overlay', 'fill-opacity', sunAltitude <= 0 ? 0.58 : 0)
    }
  }, [selectedDate, sunAltitude, buildings, shadowParts])

  useEffect(() => {
    const cafeSource = map.current?.getSource('cafes') as maplibregl.GeoJSONSource | undefined
    cafeSource?.setData(visibleCafes)
  }, [visibleCafes, mapReady])

  useEffect(() => {
    reloadBuildingData.current?.()
  }, [selectedDate])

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
  const mapStatus = {
    'loading-boundary': 'Preparing map…',
    zoom: 'Berlin · zoom in to load building shadows',
    loading: 'Loading building data…',
    ready: `${buildings.length.toLocaleString('en')} buildings visible`,
    'too-dense': 'Zoom in for building detail',
    outside: 'Outside Berlin coverage',
    error: 'Building data unavailable',
  }[dataStatus]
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
  const weatherOverlay = getWeatherOverlay(
    weatherStatus === 'ready' ? weatherAtSelectedTime : null,
  )

  useEffect(() => {
    const currentMap = map.current
    if (!currentMap?.getLayer('weather-overlay')) return
    currentMap.setPaintProperty('weather-overlay', 'fill-color', weatherOverlay.color)
    currentMap.setPaintProperty('weather-overlay', 'fill-opacity', weatherOverlay.opacity)
  }, [mapReady, weatherOverlay.color, weatherOverlay.opacity])

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>Sunny</h1>
          <p className="map-status" aria-live="polite">{mapStatus}</p>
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

        {selectedBuilding && (
          <aside className="info-card" aria-live="polite">
            <p className="info-label">Selected building</p>
            <h2>{selectedBuilding.name}</h2>
            <p><strong>{getHeightDescription(selectedBuilding)}</strong></p>
          </aside>
        )}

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
          <div className="weather-summary" aria-live="polite">
            <div>
              <strong>Weather at pin</strong>
              <span>{weatherSummary}</span>
            </div>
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
          <div className="cafe-controls">
            <label>
              <input
                type="checkbox"
                checked={outdoorSeatingOnly}
                onChange={(event) => setOutdoorSeatingOnly(event.target.checked)}
              />
              Outdoor seating only
            </label>
            <span>{visibleCafes.features.length.toLocaleString('en')} cafés</span>
            <small>
              Click markers for details · green = outdoor seating mapped ·{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
                © OpenStreetMap contributors · ODbL
              </a>
            </small>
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
        <span>Regional cloud forecast · no trees or roof detail</span>
        <span>Official Berlin WFS · shadow buffer adapts to sun height (250–2,000 m)</span>
      </footer>
    </main>
  )
}

export default App
