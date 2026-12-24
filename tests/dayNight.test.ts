import { describe, expect, it } from 'vitest'
import { getDayNightTheme } from '../src/dayNight'

describe('day/night map theme', () => {
  it('moves smoothly between night and day palettes', () => {
    const night = getDayNightTheme(-Math.PI / 2, 0)
    const day = getDayNightTheme(Math.PI / 2, 0)
    const twilight = getDayNightTheme(0, 0)

    expect(night.nightOverlayOpacity).toBeCloseTo(0.55)
    expect(day.nightOverlayOpacity).toBe(0)
    expect(night.skyColor).not.toBe(day.skyColor)
    expect(twilight.skyColor).not.toBe(night.skyColor)
    expect(twilight.skyColor).not.toBe(day.skyColor)
  })

  it('keeps animated lighting values within valid ranges', () => {
    const theme = getDayNightTheme(-0.2, -Math.PI / 2)

    expect(theme.lightAzimuth).toBeGreaterThanOrEqual(0)
    expect(theme.lightAzimuth).toBeLessThan(360)
    expect(theme.lightPolarAngle).toBeGreaterThanOrEqual(20)
    expect(theme.lightPolarAngle).toBeLessThanOrEqual(85)
    expect(theme.lightIntensity).toBeGreaterThanOrEqual(0.22)
    expect(theme.lightIntensity).toBeLessThanOrEqual(0.9)
  })

  it('maps SunCalc azimuth to the map light compass', () => {
    expect(getDayNightTheme(Math.PI / 4, -Math.PI / 2).lightAzimuth).toBeCloseTo(90)
    expect(getDayNightTheme(Math.PI / 4, 0).lightAzimuth).toBeCloseTo(180)
    expect(getDayNightTheme(Math.PI / 4, Math.PI / 2).lightAzimuth).toBeCloseTo(270)
  })
})

describe('day/night theme performance budget', () => {
  it('calculates 20,000 solar themes in under 500 ms', () => {
    const start = performance.now()
    for (let index = 0; index < 20_000; index += 1) {
      getDayNightTheme((index % 180 - 90) * Math.PI / 180, index * 0.001)
    }

    expect(performance.now() - start).toBeLessThan(500)
  })
})
