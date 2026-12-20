import type { MultiPolygon } from 'geojson'
import type { Building } from './berlinData'
import type { Position } from './shadows'
import type { HourlyWeather } from './weather'

export type CafeSunStatus =
  | 'likely-sunny'
  | 'unknown'
  | 'not-sunny'

export type CafeSunEstimate = {
  status: CafeSunStatus
  sampledNearby: number
}

type Bounds = {
  west: number
  south: number
  east: number
  north: number
}

type IndexedPolygon = {
  bounds: Bounds
  rings: Position[][]
}

const OUTDOOR_SAMPLE_RADII_METERS = [5, 10, 15, 20]
const OUTDOOR_SAMPLE_COUNT = 16
const MIN_OUTDOOR_SAMPLE_COUNT = 4
const EARTH_RADIUS_METERS = 6378137
const SUNNY_SAMPLE_RATIO = 0.7
const CAFE_SUN_MARKER_COLORS: Record<CafeSunStatus, string> = {
  'likely-sunny': '#e9aa36',
  unknown: '#92979b',
  'not-sunny': '#171717',
}

function getRingBounds(ring: Position[]): Bounds {
  return {
    west: Math.min(...ring.map(([longitude]) => longitude)),
    south: Math.min(...ring.map(([, latitude]) => latitude)),
    east: Math.max(...ring.map(([longitude]) => longitude)),
    north: Math.max(...ring.map(([, latitude]) => latitude)),
  }
}

function pointInRing(point: Position, ring: Position[]) {
  let inside = false
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [longitude, latitude] = ring[index]
    const [previousLongitude, previousLatitude] = ring[previous]
    const crosses = (latitude > point[1]) !== (previousLatitude > point[1]) &&
      point[0] <
        ((previousLongitude - longitude) * (point[1] - latitude)) /
          (previousLatitude - latitude) +
          longitude
    if (crosses) inside = !inside
  }
  return inside
}

function pointInPolygon(point: Position, rings: Position[][]) {
  return Boolean(rings[0] && pointInRing(point, rings[0])) &&
    !rings.slice(1).some((ring) => pointInRing(point, ring))
}

function createPolygonLookup(
  polygonRings: Position[][][],
): ((point: Position) => boolean) | null {
  const polygons: IndexedPolygon[] = polygonRings.flatMap((rings) => {
    const exteriorRing = rings[0]
    if (!exteriorRing || exteriorRing.length < 4) return []
    return [{ bounds: getRingBounds(exteriorRing), rings }]
  })
  if (polygons.length === 0) return null

  return (point) => polygons.some(({ bounds, rings }) =>
    point[0] >= bounds.west &&
    point[0] <= bounds.east &&
    point[1] >= bounds.south &&
    point[1] <= bounds.north &&
    pointInPolygon(point, rings)
  )
}

export function createShadowLookup(
  geometry: MultiPolygon | null,
): ((point: Position) => boolean) | null {
  if (!geometry || geometry.coordinates.length === 0) return null
  const polygonRings = geometry.coordinates.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([longitude, latitude]) => [longitude, latitude] as Position),
    ),
  )
  return createPolygonLookup(polygonRings)
}

export function createBuildingFootprintLookup(
  buildings: Building[],
): ((point: Position) => boolean) | null {
  return createPolygonLookup(buildings.map((building) => [
    building.polygon,
    ...building.holes,
  ]))
}

export function getCafeSunStatus(
  isInBuildingShadow: boolean | null,
  weather: HourlyWeather | null,
  sunIsUp: boolean,
  isCafePointInsideBuilding = false,
): CafeSunStatus {
  if (!sunIsUp) return 'not-sunny'
  if (weather && weather.precipitation !== null && weather.precipitation >= 0.1) {
    return 'not-sunny'
  }
  const weatherSuggestsSun = weather !== null &&
    weather.cloudCover !== null &&
    weather.directRadiation !== null &&
    weather.cloudCover <= 70 &&
    weather.directRadiation >= 120
  const weatherSuggestsNoSun = weather !== null &&
    ((weather.cloudCover !== null && weather.cloudCover > 70) ||
      (weather.directRadiation !== null && weather.directRadiation < 120))
  if (weatherSuggestsNoSun) return 'not-sunny'
  if (isCafePointInsideBuilding) return 'unknown'
  if (isInBuildingShadow === true) return 'not-sunny'
  if (isInBuildingShadow === false && weatherSuggestsSun) return 'likely-sunny'
  return 'unknown'
}

function offsetPosition(position: Position, bearing: number, distanceMeters: number): Position {
  const latitudeRadians = position[1] * Math.PI / 180
  const bearingRadians = bearing * Math.PI / 180
  const eastMeters = Math.sin(bearingRadians) * distanceMeters
  const northMeters = Math.cos(bearingRadians) * distanceMeters
  return [
    position[0] + eastMeters / (EARTH_RADIUS_METERS * Math.cos(latitudeRadians)) * 180 / Math.PI,
    position[1] + northMeters / EARTH_RADIUS_METERS * 180 / Math.PI,
  ]
}

function getNearbyOutdoorSamples(
  position: Position,
  isInsideBuilding: (point: Position) => boolean,
) {
  let bestSamples: Position[] = []
  for (const radius of OUTDOOR_SAMPLE_RADII_METERS) {
    const samples = Array.from({ length: OUTDOOR_SAMPLE_COUNT }, (_, index) =>
      offsetPosition(position, index * 360 / OUTDOOR_SAMPLE_COUNT, radius),
    ).filter((point) => !isInsideBuilding(point))

    if (samples.length >= MIN_OUTDOOR_SAMPLE_COUNT) return samples
    if (samples.length > bestSamples.length) bestSamples = samples
  }
  return bestSamples.length >= MIN_OUTDOOR_SAMPLE_COUNT ? bestSamples : []
}

export function getNearbyCafeSunEstimate(
  position: Position,
  isInsideBuilding: ((point: Position) => boolean) | null,
  isInBuildingShadow: ((point: Position) => boolean) | null,
  weather: HourlyWeather | null,
  sunIsUp: boolean,
): CafeSunEstimate {
  const weatherStatus = getCafeSunStatus(false, weather, sunIsUp)
  if (weatherStatus === 'not-sunny') return { status: 'not-sunny', sampledNearby: 0 }

  if (!isInsideBuilding || !isInBuildingShadow) {
    return { status: 'unknown', sampledNearby: 0 }
  }

  if (!isInsideBuilding(position)) {
    return {
      status: getCafeSunStatus(isInBuildingShadow(position), weather, sunIsUp),
      sampledNearby: 0,
    }
  }

  const samples = getNearbyOutdoorSamples(position, isInsideBuilding)
  if (samples.length === 0) return { status: 'unknown', sampledNearby: 0 }

  const statuses = samples.map((sample) =>
    getCafeSunStatus(isInBuildingShadow(sample), weather, sunIsUp),
  )
  const sunnyCount = statuses.filter((status) => status === 'likely-sunny').length
  const shadedCount = statuses.filter((status) => status === 'not-sunny').length
  const sunnyRatio = sunnyCount / statuses.length
  const shadedRatio = shadedCount / statuses.length

  return {
    status: sunnyRatio >= SUNNY_SAMPLE_RATIO
      ? 'likely-sunny'
      : shadedRatio >= SUNNY_SAMPLE_RATIO
        ? 'not-sunny'
        : 'unknown',
    sampledNearby: samples.length,
  }
}

export function getCafeSunStatusLabel(status: CafeSunStatus) {
  return {
    'likely-sunny': 'Probably sunny nearby',
    unknown: 'Unknown',
    'not-sunny': 'Not sunny / shade',
  }[status]
}

export function getCafeSunMarkerColor(status: CafeSunStatus) {
  return CAFE_SUN_MARKER_COLORS[status]
}
