import type { FeatureCollection, Point } from 'geojson'

export type OutdoorSeating = 'yes' | 'no' | 'unknown'

export function filterCafes<T extends { outdoor_seating: OutdoorSeating }>(
  cafes: FeatureCollection<Point, T>,
  confirmedOutdoorOnly: boolean,
): FeatureCollection<Point, T> {
  return {
    type: 'FeatureCollection',
    features: cafes.features.filter(({ properties }) =>
      properties.outdoor_seating !== 'no' &&
      (!confirmedOutdoorOnly || properties.outdoor_seating === 'yes')
    ),
  }
}

export function filterRestaurants<T extends { outdoor_seating: OutdoorSeating }>(
  restaurants: FeatureCollection<Point, T>,
  confirmedOutdoorOnly = false,
): FeatureCollection<Point, T> {
  return {
    type: 'FeatureCollection',
    features: restaurants.features.filter(({ properties }) =>
      properties.outdoor_seating !== 'no' &&
      (!confirmedOutdoorOnly || properties.outdoor_seating === 'yes')
    ),
  }
}
