import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from 'geojson'
import {
  createBuildingFootprintLookup,
  createShadowLookup,
  getCafeSunStatus,
} from '../src/cafeSun'
import type { Building } from '../src/berlinData'
import type { HourlyWeather } from '../src/weather'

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
})
