import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, Point } from 'geojson'
import { filterRestaurants } from '../src/cafes'

type RestaurantProperties = {
  osm_type: string
  osm_id: number
  name: string
  outdoor_seating: 'yes' | 'no' | 'unknown'
}

const restaurants = JSON.parse(
  readFileSync(new URL('../public/data/berlin-restaurants.geojson', import.meta.url), 'utf8'),
) as FeatureCollection<Point, RestaurantProperties>

describe('OpenStreetMap Berlin restaurant dataset', () => {
  it('contains restaurant points with valid Berlin coordinates and seating states', () => {
    expect(restaurants.features.length).toBeGreaterThan(4000)
    expect(restaurants.features.every((restaurant) =>
      restaurant.geometry.type === 'Point' &&
      restaurant.geometry.coordinates[0] > 13 &&
      restaurant.geometry.coordinates[0] < 14 &&
      restaurant.geometry.coordinates[1] > 52 &&
      restaurant.geometry.coordinates[1] < 53 &&
      ['yes', 'no', 'unknown'].includes(restaurant.properties.outdoor_seating) &&
      ['node', 'way', 'relation'].includes(restaurant.properties.osm_type) &&
      Number.isSafeInteger(restaurant.properties.osm_id)
    )).toBe(true)
  })

  it('retains restaurants with unknown seating and removes only explicit no', () => {
    const visibleRestaurants = filterRestaurants(restaurants)
    expect(visibleRestaurants.features.length).toBeGreaterThan(4000)
    expect(visibleRestaurants.features.every(({ properties }) =>
      properties.outdoor_seating !== 'no'
    )).toBe(true)
    expect(visibleRestaurants.features.some(({ properties }) =>
      properties.outdoor_seating === 'unknown'
    )).toBe(true)
  })
})
