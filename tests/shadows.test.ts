import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import {
  getShadowBearingDegrees,
  makeShadowsGeoJson,
  type Position,
  type ShadowGeometry,
} from '../src/shadows'

const heightData = JSON.parse(
  readFileSync(new URL('../public/data/berlin-building-heights.geojson', import.meta.url), 'utf8'),
) as FeatureCollection

function getShadowParts(): ShadowGeometry[] {
  return heightData.features.flatMap((feature) => {
    const height = Number(feature.properties?.hoehe)
    if (!feature.geometry || !Number.isFinite(height) || height <= 0) return []

    const polygons = feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.type === 'MultiPolygon'
        ? feature.geometry.coordinates
        : []

    return polygons.map((rings) => ({
      height,
      rings: rings.map((ring) =>
        ring.map(([longitude, latitude]) => [longitude, latitude] as Position),
      ),
    }))
  })
}

describe('makeShadowsGeoJson', () => {
  it('uses the opposite compass direction for shadows', () => {
    expect(getShadowBearingDegrees(-Math.PI / 2)).toBeCloseTo(270)
    expect(getShadowBearingDegrees(0)).toBeCloseTo(0)
    expect(getShadowBearingDegrees(Math.PI / 2)).toBeCloseTo(90)
  })

  it('keeps winter sunrise shadows separate for the Berlin height dataset', () => {
    const shadowParts = getShadowParts()
    const shadows = makeShadowsGeoJson(new Date('2026-12-05T07:15:00.000Z'), shadowParts)

    expect(shadows.features).toHaveLength(1)
    const geometry = shadows.features[0].geometry
    expect(geometry.type).toBe('MultiPolygon')
    if (geometry.type !== 'MultiPolygon') throw new Error('Expected MultiPolygon shadow geometry')
    expect(geometry.coordinates).toHaveLength(shadowParts.length)
    expect(geometry.coordinates.flat(3).every(Number.isFinite)).toBe(true)
  })

  it('keeps bundled Berlin shadow generation under its 1.5 s performance budget', () => {
    const startedAt = performance.now()
    const shadows = makeShadowsGeoJson(new Date('2026-12-05T07:15:00.000Z'), getShadowParts())

    expect(shadows.features).toHaveLength(1)
    expect(performance.now() - startedAt).toBeLessThan(1500)
  })
})
