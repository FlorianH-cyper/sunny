import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, Point } from 'geojson'

type CafeProperties = {
  osm_type: string
  osm_id: number
  name: string
  outdoor_seating: 'yes' | 'no' | 'unknown'
}

const cafes = JSON.parse(
  readFileSync(new URL('../public/data/berlin-cafes.geojson', import.meta.url), 'utf8'),
) as FeatureCollection<Point, CafeProperties>

describe('OpenStreetMap Berlin café dataset', () => {
  it('contains Berlin café points with valid coordinates and outdoor-seating status', () => {
    expect(cafes.features.length).toBeGreaterThan(2000)
    expect(cafes.features.every((cafe) =>
      cafe.geometry.type === 'Point' &&
      cafe.geometry.coordinates[0] > 13 &&
      cafe.geometry.coordinates[0] < 14 &&
      cafe.geometry.coordinates[1] > 52 &&
      cafe.geometry.coordinates[1] < 53 &&
      ['yes', 'no', 'unknown'].includes(cafe.properties.outdoor_seating) &&
      Number.isSafeInteger(cafe.properties.osm_id)
    )).toBe(true)
  })

  it('keeps mapped, negative, and unspecified outdoor-seating facts distinct', () => {
    const seatingValues = new Set(cafes.features.map((cafe) => cafe.properties.outdoor_seating))
    expect(seatingValues).toEqual(new Set(['yes', 'no', 'unknown']))
  })
})
