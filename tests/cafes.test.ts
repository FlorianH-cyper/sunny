import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, Point } from 'geojson'
import { filterCafes, filterRestaurants } from '../src/cafes'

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

  it('always excludes cafés confirmed to have no outdoor seating', () => {
    const seatingValues: CafeProperties['outdoor_seating'][] = ['yes', 'unknown', 'no']
    const sample: FeatureCollection<Point, Pick<CafeProperties, 'outdoor_seating'>> = {
      type: 'FeatureCollection',
      features: seatingValues.map((outdoor_seating, index) => ({
        type: 'Feature',
        properties: { outdoor_seating },
        geometry: { type: 'Point', coordinates: [13 + index / 10, 52] },
      })),
    }

    expect(filterCafes(sample, false).features.map((cafe) => cafe.properties.outdoor_seating))
      .toEqual(['yes', 'unknown'])
    expect(filterCafes(sample, true).features.map((cafe) => cafe.properties.outdoor_seating))
      .toEqual(['yes'])
  })

  it('applies the confirmed-outdoor filter to restaurants while always excluding explicit no tags', () => {
    const seatingValues: CafeProperties['outdoor_seating'][] = ['yes', 'unknown', 'no']
    const sample: FeatureCollection<Point, Pick<CafeProperties, 'outdoor_seating'>> = {
      type: 'FeatureCollection',
      features: seatingValues.map((outdoor_seating, index) => ({
        type: 'Feature',
        properties: { outdoor_seating },
        geometry: { type: 'Point', coordinates: [13 + index / 10, 52] },
      })),
    }

    expect(filterRestaurants(sample, false).features.map((restaurant) => restaurant.properties.outdoor_seating))
      .toEqual(['yes', 'unknown'])
    expect(filterRestaurants(sample, true).features.map((restaurant) => restaurant.properties.outdoor_seating))
      .toEqual(['yes'])
  })
})
