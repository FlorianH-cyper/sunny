import type { FeatureCollection, Geometry } from 'geojson'
import { radians, type Position, type ShadowGeometry } from './shadows'

export type Bounds = {
  west: number
  south: number
  east: number
  north: number
}

export type Building = {
  id: string
  name: string
  height: number | null
  heightRange: [number, number] | null
  heightPartCount: number
  focus: boolean
  polygon: Position[]
  holes: Position[][]
}

export type ShadowPart = ShadowGeometry & {
  id: string
  centroid: Position
  focus: boolean
  street?: string
  houseNumber?: string
}

export type BuildingData = {
  buildings: Building[]
  shadowParts: ShadowPart[]
}

export type BerlinDataResult =
  | { status: 'ready'; data: BuildingData }
  | { status: 'too-dense'; matched: number }

type WfsFeature = GeoJSON.Feature<Geometry, Record<string, unknown>>
type WfsFeatureCollection = FeatureCollection<Geometry, Record<string, unknown>> & {
  numberMatched?: number | string
  totalFeatures?: number | string
}

export const FOCUS_BUILDING_ID = 'gebaeude.DEBE01YYK0000CKe'
export const MIN_DATA_ZOOM = 15.5
export const MAX_WFS_FEATURES = 5000
export const SHADOW_BUFFER_METERS = 250
export const MAX_SHADOW_BUFFER_METERS = 2000
export const MAX_BUILDING_HEIGHT_METERS = 30
const REGION_CONTEXT_METERS = 400
const SPATIAL_CELL_SIZE = 0.00025
export const BUILDING_CACHE_TILE_METERS = 500
export const BUILDING_CACHE_MAX_TILES = 64
const CACHE_GRID_ORIGIN: Position = [13, 52]

const WFS_ENDPOINTS = {
  footprints: {
    url: 'https://gdi.berlin.de/services/wfs/alkis_gebaeude',
    typeName: 'alkis_gebaeude:gebaeude',
  },
  heights: {
    url: 'https://gdi.berlin.de/services/wfs/ua_gebaeudehoehen',
    typeName: 'ua_gebaeudehoehen:gebaeudehoehen',
  },
}

function polygonCentroid(polygon: Position[]): Position {
  if (polygon.length === 0) return [0, 0]
  const longitude = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length
  const latitude = polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length
  return [longitude, latitude]
}

function distanceMeters(a: Position, b: Position) {
  const latitude = radians((a[1] + b[1]) / 2)
  const east = radians(a[0] - b[0]) * 6378137 * Math.cos(latitude)
  const north = radians(a[1] - b[1]) * 6378137
  return Math.hypot(east, north)
}

function polygonParts(feature: WfsFeature): Position[][][] {
  const geometry = feature.geometry
  if (!geometry) return []
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates.map((ring) =>
      ring.map((point) => [point[0], point[1]] as Position),
    )]
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map((point) => [point[0], point[1]] as Position),
      ),
    )
  }
  return []
}

function pointInRing(point: Position, ring: Position[]) {
  let inside = false
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x, y] = ring[index]
    const [previousX, previousY] = ring[previous]
    const crosses = (y > point[1]) !== (previousY > point[1]) &&
      point[0] < ((previousX - x) * (point[1] - y)) / (previousY - y) + x
    if (crosses) inside = !inside
  }
  return inside
}

function pointInPolygon(point: Position, rings: Position[][]) {
  return Boolean(rings[0] && pointInRing(point, rings[0])) &&
    !rings.slice(1).some((ring) => pointInRing(point, ring))
}

function getPolygonBounds(rings: Position[][]): Bounds {
  const positions = rings.flat()
  return {
    west: Math.min(...positions.map(([longitude]) => longitude)),
    south: Math.min(...positions.map(([, latitude]) => latitude)),
    east: Math.max(...positions.map(([longitude]) => longitude)),
    north: Math.max(...positions.map(([, latitude]) => latitude)),
  }
}

function createHeightIndex(parts: ShadowPart[]) {
  const cells = new Map<string, ShadowPart[]>()
  for (const part of parts) {
    const key = `${Math.floor(part.centroid[0] / SPATIAL_CELL_SIZE)}:${Math.floor(part.centroid[1] / SPATIAL_CELL_SIZE)}`
    const bucket = cells.get(key) ?? []
    bucket.push(part)
    cells.set(key, bucket)
  }

  return (bounds: Bounds): ShadowPart[] => {
    const west = Math.floor(bounds.west / SPATIAL_CELL_SIZE)
    const south = Math.floor(bounds.south / SPATIAL_CELL_SIZE)
    const east = Math.floor(bounds.east / SPATIAL_CELL_SIZE)
    const north = Math.floor(bounds.north / SPATIAL_CELL_SIZE)
    const matches = new Set<ShadowPart>()
    for (let x = west; x <= east; x += 1) {
      for (let y = south; y <= north; y += 1) {
        for (const part of cells.get(`${x}:${y}`) ?? []) matches.add(part)
      }
    }
    return [...matches]
  }
}

function loadDataFromFeatures(footprints: WfsFeature[], heights: WfsFeature[]): BuildingData {
  const focusFootprint = footprints.find(
    (feature) => String(feature.id ?? feature.properties?.uuid ?? '') === FOCUS_BUILDING_ID,
  )
  const focusRings = focusFootprint ? polygonParts(focusFootprint)[0] : undefined

  const shadowParts = heights.flatMap((feature) => {
    const height = Number(feature.properties?.hoehe)
    if (!Number.isFinite(height) || height <= 0) return []
    return polygonParts(feature).map((rings, index) => {
      const centroid = polygonCentroid(rings[0] ?? [])
      const street = feature.properties?.strasse
      const houseNumber = feature.properties?.hnr
      return {
        id: `${feature.id ?? feature.properties?.gml_id ?? 'height'}:${index}`,
        height,
        rings,
        centroid,
        focus: Boolean(focusRings && pointInPolygon(centroid, focusRings)),
        street: typeof street === 'string' && street ? street : undefined,
        houseNumber: typeof houseNumber === 'string' && houseNumber ? houseNumber : undefined,
      }
    })
  })
  const findNearbyParts = createHeightIndex(shadowParts)

  const buildings = footprints.flatMap((feature) => {
    const featureId = String(feature.id ?? feature.properties?.uuid ?? '')
    const address = feature.properties?.namlag
    return polygonParts(feature).map((rings, index) => {
      const polygon = rings[0] ?? []
      const focus = featureId === FOCUS_BUILDING_ID
      const polygonBounds = getPolygonBounds(rings)
      const candidates = findNearbyParts(polygonBounds)
      const components = candidates.filter((part) => pointInPolygon(part.centroid, rings))
      const nearby = components.length
        ? components
        : findNearbyParts({
          west: polygonBounds.west - 0.00015,
          south: polygonBounds.south - 0.00015,
          east: polygonBounds.east + 0.00015,
          north: polygonBounds.north + 0.00015,
        }).filter((part) => distanceMeters(polygonCentroid(polygon), part.centroid) <= 12)
      const componentHeights = nearby.map((part) => part.height)
      const heightRange: [number, number] | null = componentHeights.length
        ? [Math.min(...componentHeights), Math.max(...componentHeights)]
        : null
      const heightPart = nearby[0]
      const streetName = heightPart?.street
      const houseNumber = heightPart?.houseNumber
      const fallbackName = streetName
        ? `${streetName}${houseNumber ? ` ${houseNumber}` : ''}`
        : String(feature.properties?.bezbat || 'Berliner Gebäude')
      return {
        id: `${featureId}:${index}`,
        name: focus
          ? 'AOK-Bundesverband · Rosenthaler Straße 31'
          : typeof address === 'string' && address
            ? address
            : fallbackName,
        height: heightRange?.[1] ?? null,
        heightRange,
        heightPartCount: nearby.length,
        focus,
        polygon,
        holes: rings.slice(1),
      }
    })
  })

  return { buildings, shadowParts }
}

function getMatchedCount(collection: WfsFeatureCollection) {
  const count = Number(collection.numberMatched ?? collection.totalFeatures)
  return Number.isFinite(count) ? count : collection.features.length
}

async function fetchWfsFeatures(
  endpoint: (typeof WFS_ENDPOINTS)[keyof typeof WFS_ENDPOINTS],
  bounds: Bounds,
  signal: AbortSignal,
): Promise<WfsFeatureCollection> {
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: endpoint.typeName,
    outputFormat: 'application/json',
    srsName: 'CRS:84',
    count: String(MAX_WFS_FEATURES + 1),
    bbox: `${bounds.west},${bounds.south},${bounds.east},${bounds.north},CRS:84`,
  })
  const response = await fetch(`${endpoint.url}?${params}`, { signal })
  if (!response.ok) {
    throw new Error(`Berlin WFS request failed (${response.status})`)
  }
  const collection: unknown = await response.json()
  if (
    typeof collection !== 'object' ||
    collection === null ||
    !('features' in collection) ||
    !Array.isArray(collection.features)
  ) {
    throw new Error(`Berlin WFS returned invalid GeoJSON for ${endpoint.typeName}`)
  }
  return collection as WfsFeatureCollection
}

export async function fetchBerlinBuildingData(
  bounds: Bounds,
  signal: AbortSignal,
): Promise<BerlinDataResult> {
  const [footprints, heights] = await Promise.all([
    fetchWfsFeatures(WFS_ENDPOINTS.footprints, bounds, signal),
    fetchWfsFeatures(WFS_ENDPOINTS.heights, bounds, signal),
  ])
  const matched = Math.max(getMatchedCount(footprints), getMatchedCount(heights))
  if (
    matched > MAX_WFS_FEATURES ||
    footprints.features.length > MAX_WFS_FEATURES ||
    heights.features.length > MAX_WFS_FEATURES
  ) {
    return { status: 'too-dense', matched }
  }
  return {
    status: 'ready',
    data: loadDataFromFeatures(
      footprints.features as WfsFeature[],
      heights.features as WfsFeature[],
    ),
  }
}

type BuildingDataFetcher = (
  bounds: Bounds,
  signal: AbortSignal,
) => Promise<BerlinDataResult>

export type BuildingDataCacheEntry =
  | { status: 'pending'; promise: Promise<BerlinDataResult> }
  | { status: 'ready'; result: BerlinDataResult }

export class BuildingDataCache {
  private readonly entries = new Map<string, BuildingDataCacheEntry>()
  private readonly controllers = new Map<string, AbortController>()
  private readonly fetcher: BuildingDataFetcher

  constructor(fetcher: BuildingDataFetcher = fetchBerlinBuildingData) {
    this.fetcher = fetcher
  }

  get(key: string, bounds: Bounds): Promise<BerlinDataResult> {
    const existing = this.entries.get(key)
    if (existing) {
      this.entries.delete(key)
      this.entries.set(key, existing)
      return existing.status === 'pending' ? existing.promise : Promise.resolve(existing.result)
    }

    const controller = new AbortController()
    this.controllers.set(key, controller)
    const promise = this.fetcher(bounds, controller.signal)
      .then((result) => {
        this.controllers.delete(key)
        this.entries.delete(key)
        this.entries.set(key, { status: 'ready', result })
        this.prune()
        return result
      })
      .catch((error) => {
        this.controllers.delete(key)
        this.entries.delete(key)
        throw error
      })
    this.entries.set(key, { status: 'pending', promise })
    this.prune()
    return promise
  }

  abortAll() {
    this.controllers.forEach((controller) => controller.abort())
    this.controllers.clear()
  }

  private prune() {
    while (this.entries.size > BUILDING_CACHE_MAX_TILES) {
      const oldestKey = this.entries.keys().next().value
      if (typeof oldestKey !== 'string') break
      this.controllers.get(oldestKey)?.abort()
      this.controllers.delete(oldestKey)
      this.entries.delete(oldestKey)
    }
  }

  clear() {
    this.abortAll()
    this.entries.clear()
  }
}

export type DataTile = {
  key: string
  bounds: Bounds
}

export function getDynamicShadowBuffer(sunAltitudeDegrees: number): number {
  if (!Number.isFinite(sunAltitudeDegrees)) {
    return MAX_SHADOW_BUFFER_METERS
  }
  if (sunAltitudeDegrees <= 0) return SHADOW_BUFFER_METERS
  const altitudeRadians = sunAltitudeDegrees * Math.PI / 180
  const geometricBuffer = MAX_BUILDING_HEIGHT_METERS / Math.tan(altitudeRadians)
  return Math.round(Math.min(
    MAX_SHADOW_BUFFER_METERS,
    Math.max(SHADOW_BUFFER_METERS, geometricBuffer),
  ))
}

export function getBuildingDataTiles(
  viewport: Bounds,
  shadowBufferMeters = SHADOW_BUFFER_METERS,
): DataTile[] {
  const latitude = (viewport.south + viewport.north) / 2
  const tileSize = {
    latitude: BUILDING_CACHE_TILE_METERS / 111_320,
    longitude: BUILDING_CACHE_TILE_METERS / (111_320 * Math.cos(radians(latitude))),
  }
  const westIndex = Math.floor((viewport.west - CACHE_GRID_ORIGIN[0]) / tileSize.longitude)
  const eastIndex = Math.floor((viewport.east - CACHE_GRID_ORIGIN[0]) / tileSize.longitude)
  const southIndex = Math.floor((viewport.south - CACHE_GRID_ORIGIN[1]) / tileSize.latitude)
  const northIndex = Math.floor((viewport.north - CACHE_GRID_ORIGIN[1]) / tileSize.latitude)
  const tiles: DataTile[] = []

  for (let longitudeIndex = westIndex; longitudeIndex <= eastIndex; longitudeIndex += 1) {
    for (let latitudeIndex = southIndex; latitudeIndex <= northIndex; latitudeIndex += 1) {
      const tile = {
        west: CACHE_GRID_ORIGIN[0] + longitudeIndex * tileSize.longitude,
        south: CACHE_GRID_ORIGIN[1] + latitudeIndex * tileSize.latitude,
        east: CACHE_GRID_ORIGIN[0] + (longitudeIndex + 1) * tileSize.longitude,
        north: CACHE_GRID_ORIGIN[1] + (latitudeIndex + 1) * tileSize.latitude,
      }
      tiles.push({
        key: `${longitudeIndex}:${latitudeIndex}:${Math.ceil(shadowBufferMeters / 100) * 100}`,
        bounds: expandBounds(tile, shadowBufferMeters),
      })
    }
  }
  return tiles
}

export function mergeBuildingDataResults(results: BerlinDataResult[]): BuildingData | null {
  if (results.some((result) => result.status === 'too-dense')) return null
  const buildings = new Map<string, Building>()
  const shadowParts = new Map<string, ShadowPart>()

  results.forEach((result) => {
    if (result.status !== 'ready') return
    result.data.buildings.forEach((building) => buildings.set(building.id, building))
    result.data.shadowParts.forEach((shadowPart) => shadowParts.set(shadowPart.id, shadowPart))
  })
  return {
    buildings: [...buildings.values()],
    shadowParts: [...shadowParts.values()],
  }
}

export function getGeoJsonBounds(collection: FeatureCollection): Bounds {
  const bounds = {
    west: Number.POSITIVE_INFINITY,
    south: Number.POSITIVE_INFINITY,
    east: Number.NEGATIVE_INFINITY,
    north: Number.NEGATIVE_INFINITY,
  }

  function visit(value: unknown) {
    if (!Array.isArray(value)) return
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      bounds.west = Math.min(bounds.west, value[0])
      bounds.south = Math.min(bounds.south, value[1])
      bounds.east = Math.max(bounds.east, value[0])
      bounds.north = Math.max(bounds.north, value[1])
      return
    }
    value.forEach(visit)
  }

  const visitGeometry = (geometry: Geometry) => {
    if (geometry.type === 'GeometryCollection') {
      geometry.geometries.forEach(visitGeometry)
    } else {
      visit(geometry.coordinates)
    }
  }
  collection.features.forEach((feature) => {
    if (feature.geometry) visitGeometry(feature.geometry)
  })
  if (![bounds.west, bounds.south, bounds.east, bounds.north].every(Number.isFinite)) {
    throw new Error('Ortsteil boundaries did not contain usable coordinates')
  }
  return bounds
}

function expandBounds(bounds: Bounds, meters: number): Bounds {
  const latitude = (bounds.south + bounds.north) / 2
  const latitudePadding = meters / 111_320
  const longitudePadding = meters / (111_320 * Math.cos(radians(latitude)))
  return {
    west: bounds.west - longitudePadding,
    south: bounds.south - latitudePadding,
    east: bounds.east + longitudePadding,
    north: bounds.north + latitudePadding,
  }
}

export function getViewportQueryBounds(
  viewport: Bounds,
  region: Bounds,
  shadowBufferMeters = SHADOW_BUFFER_METERS,
): Bounds | null {
  const requested = expandBounds(viewport, shadowBufferMeters)
  const allowed = expandBounds(region, REGION_CONTEXT_METERS)
  const bounds = {
    west: Math.max(requested.west, allowed.west),
    south: Math.max(requested.south, allowed.south),
    east: Math.min(requested.east, allowed.east),
    north: Math.min(requested.north, allowed.north),
  }
  return bounds.west < bounds.east && bounds.south < bounds.north ? bounds : null
}

export function boundsContain(container: Bounds, requested: Bounds) {
  return container.west <= requested.west &&
    container.south <= requested.south &&
    container.east >= requested.east &&
    container.north >= requested.north
}

