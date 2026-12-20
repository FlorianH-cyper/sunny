import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, MultiPolygon, Point } from 'geojson'
import { makeShadowsGeoJson } from '../src/shadows'
import {
  createBuildingFootprintLookup,
  createShadowLookup,
  getCafeSunMarkerColor,
  getCafeSunStatus,
  getNearbyCafeSunEstimate,
} from '../src/cafeSun'
import type { Building } from '../src/berlinData'
import type { HourlyWeather } from '../src/weather'

type CafeFixtureProperties = {
  name: string
  outdoor_seating: string
}

const cafes = JSON.parse(
  readFileSync(new URL('../public/data/berlin-cafes.geojson', import.meta.url), 'utf8'),
) as FeatureCollection<Point, CafeFixtureProperties>

const shadowGeometry: MultiPolygon = {
  type: 'MultiPolygon',
  coordinates: [[
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
    [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
  ]],
}

const sunnyWeather: HourlyWeather = {
  time: '2026-06-01T12:00',
  cloudCover: 10,
  directRadiation: 300,
  precipitation: 0,
}
const building: Building = {
  id: 'building-1',
  name: 'Café building',
  height: 12,
  heightRange: [12, 12],
  heightPartCount: 1,
  focus: false,
  polygon: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
  holes: [[[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]],
}

describe('café sun status', () => {
  it('detects modeled shadows while respecting polygon holes', () => {
    const isInShadow = createShadowLookup(shadowGeometry)

    expect(isInShadow?.([2, 2])).toBe(true)
    expect(isInShadow?.([5, 5])).toBe(false)
    expect(isInShadow?.([12, 12])).toBe(false)
    expect(createShadowLookup(null)).toBeNull()
  })

  it('detects café points inside building footprints, excluding courtyards', () => {
    const isInsideBuilding = createBuildingFootprintLookup([building])

    expect(isInsideBuilding?.([2, 2])).toBe(true)
    expect(isInsideBuilding?.([5, 5])).toBe(false)
    expect(isInsideBuilding?.([12, 12])).toBe(false)
    expect(createBuildingFootprintLookup([])).toBeNull()
  })

  it('returns unknown for an indoor café point and not-sunny at night', () => {
    expect(getCafeSunStatus(true, sunnyWeather, false)).toBe('not-sunny')
    expect(getCafeSunStatus(true, sunnyWeather, true)).toBe('not-sunny')
    expect(getCafeSunStatus(null, sunnyWeather, true, true)).toBe('unknown')
  })

  it('classifies likely sun, not-sunny conditions, and unavailable inputs', () => {
    expect(getCafeSunStatus(false, sunnyWeather, true)).toBe('likely-sunny')
    expect(getCafeSunStatus(true, sunnyWeather, true)).toBe('not-sunny')
    expect(getCafeSunStatus(null, sunnyWeather, true)).toBe('unknown')
    expect(getCafeSunStatus(false, { ...sunnyWeather, cloudCover: 90 }, true)).toBe('not-sunny')
    expect(getCafeSunStatus(false, { ...sunnyWeather, precipitation: 0.1 }, true)).toBe('not-sunny')
    expect(getCafeSunStatus(null, { ...sunnyWeather, precipitation: 0.1 }, true, true)).toBe('not-sunny')
    expect(getCafeSunStatus(false, null, true)).toBe('unknown')
  })

  it('estimates sun from nearby exterior points when the café pin is indoors', () => {
    const cafePosition: [number, number] = [13.4, 52.5]
    const latitudeMeters = 111320
    const longitudeMeters = latitudeMeters * Math.cos(cafePosition[1] * Math.PI / 180)
    const isInsideBuilding = ([longitude, latitude]: [number, number]) =>
      Math.hypot(
        (longitude - cafePosition[0]) * longitudeMeters,
        (latitude - cafePosition[1]) * latitudeMeters,
      ) < 8
    const sunEstimate = getNearbyCafeSunEstimate(
      cafePosition,
      isInsideBuilding,
      () => false,
      sunnyWeather,
      true,
    )

    expect(sunEstimate).toEqual({ status: 'likely-sunny', sampledNearby: 16 })
  })

  it('produces a gold marker for a real café in a sunny, unshaded outdoor sample', () => {
    const cafe = cafes.features.find(({ properties }) =>
      properties.name === 'Barachel Café' && properties.outdoor_seating === 'yes',
    )
    expect(cafe).toBeDefined()
    if (!cafe) throw new Error('Expected Barachel Café in the OSM fixture')

    const position = cafe.geometry.coordinates as Position
    const longitudeRadius = 2.5 /
      (6378137 * Math.cos(position[1] * Math.PI / 180)) * 180 / Math.PI
    const latitudeRadius = 2.5 / 6378137 * 180 / Math.PI
    const polygon: Position[] = [
      [position[0] - longitudeRadius, position[1] - latitudeRadius],
      [position[0] + longitudeRadius, position[1] - latitudeRadius],
      [position[0] + longitudeRadius, position[1] + latitudeRadius],
      [position[0] - longitudeRadius, position[1] + latitudeRadius],
      [position[0] - longitudeRadius, position[1] - latitudeRadius],
    ]
    const sunnyTestBuilding: Building = {
      id: 'sunny-café-test-building',
      name: 'Sunny café test building',
      height: 2,
      heightRange: [2, 2],
      heightPartCount: 1,
      focus: false,
      polygon,
      holes: [],
    }
    const shadowGeometryForCafe = makeShadowsGeoJson(
      new Date('2026-06-20T12:00:00+02:00'),
      [{ height: 2, rings: [polygon] }],
    ).features[0]?.geometry
    expect(shadowGeometryForCafe?.type).toBe('MultiPolygon')

    const estimate = getNearbyCafeSunEstimate(
      position,
      createBuildingFootprintLookup([sunnyTestBuilding]),
      createShadowLookup(shadowGeometryForCafe?.type === 'MultiPolygon' ? shadowGeometryForCafe : null),
      { ...sunnyWeather, time: '2026-06-20T12:00' },
      true,
    )

    expect(estimate).toEqual({ status: 'likely-sunny', sampledNearby: 16 })
    expect(getCafeSunMarkerColor(estimate.status)).toBe('#e9aa36')
  })

  it('keeps using the café point when it is already outside a building', () => {
    expect(getNearbyCafeSunEstimate(
      [13.4, 52.5],
      () => false,
      () => false,
      sunnyWeather,
      true,
    )).toEqual({ status: 'likely-sunny', sampledNearby: 0 })
  })

  it('keeps indoor café estimates unknown when nearby conditions are mixed or unavailable', () => {
    const cafePosition: [number, number] = [13.4, 52.5]
    const isInsideBuilding = (point: [number, number]) => point[0] === cafePosition[0] &&
      point[1] === cafePosition[1]
    const mixedEstimate = getNearbyCafeSunEstimate(
      cafePosition,
      isInsideBuilding,
      ([longitude]) => longitude > cafePosition[0],
      sunnyWeather,
      true,
    )
    const unavailableEstimate = getNearbyCafeSunEstimate(
      cafePosition,
      () => true,
      () => false,
      sunnyWeather,
      true,
    )

    expect(mixedEstimate.status).toBe('unknown')
    expect(mixedEstimate.sampledNearby).toBe(16)
    expect(unavailableEstimate).toEqual({ status: 'unknown', sampledNearby: 0 })
  })

  it('requires at least 70% agreement before assigning an indoor café status', () => {
    const cafePosition: [number, number] = [13.4, 52.5]
    const isInsideBuilding = ([longitude, latitude]: [number, number]) =>
      longitude === cafePosition[0] && latitude === cafePosition[1]
    const estimateWithSunnySamples = (sunnySamples: number) => {
      let sampleIndex = 0
      return getNearbyCafeSunEstimate(
        cafePosition,
        isInsideBuilding,
        () => sampleIndex++ >= sunnySamples,
        sunnyWeather,
        true,
      )
    }

    expect(estimateWithSunnySamples(12).status).toBe('likely-sunny')
    expect(estimateWithSunnySamples(11).status).toBe('unknown')
    expect(estimateWithSunnySamples(4).status).toBe('not-sunny')
  })

  it('keeps weather-based shade status when no nearby outdoor samples are needed', () => {
    expect(getNearbyCafeSunEstimate(
      [13.4, 52.5],
      () => true,
      () => false,
      { ...sunnyWeather, cloudCover: 90 },
      true,
    )).toEqual({ status: 'not-sunny', sampledNearby: 0 })
  })
})
