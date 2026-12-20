import type { MultiPolygon } from 'geojson'
import type { Building } from './berlinData'
import type { Position } from './shadows'
import type { HourlyWeather } from './weather'

export type CafeSunStatus =
  | 'sunny'
  | 'cloudy'
  | 'rain'
  | 'building-shade'
  | 'terrace-unknown'
  | 'night'
  | 'unknown'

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
  if (!sunIsUp) return 'night'
  if (weather && weather.precipitation !== null && weather.precipitation >= 0.1) return 'rain'
  if (isCafePointInsideBuilding) return 'terrace-unknown'
  if (isInBuildingShadow === true) return 'building-shade'
  if (isInBuildingShadow === null || !weather) return 'unknown'
  if (
    weather.cloudCover !== null &&
    weather.directRadiation !== null &&
    weather.cloudCover <= 70 &&
    weather.directRadiation >= 120
  ) return 'sunny'
  if (weather.cloudCover !== null || weather.directRadiation !== null) return 'cloudy'
  return 'unknown'
}

export function getCafeSunStatusLabel(status: CafeSunStatus) {
  return {
    sunny: 'Sun possible',
    cloudy: 'Cloudy',
    rain: 'Rain forecast',
    'building-shade': 'Café point in modeled shade',
    'terrace-unknown': 'Terrace location unknown',
    night: 'No sun above horizon',
    unknown: 'Sun status unavailable',
  }[status]
}
