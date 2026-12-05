import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import {
  getGeoJsonBounds,
  getViewportQueryBounds,
  type Bounds,
} from '../src/berlinData'

const neighborhoods = JSON.parse(
  readFileSync(new URL('../public/data/berlin-neighborhoods.geojson', import.meta.url), 'utf8'),
) as FeatureCollection

describe('Berlin neighborhood coverage', () => {
  it('uses the official Mitte and Prenzlauer Berg boundaries', () => {
    expect(neighborhoods.features.map((feature) => feature.properties?.nam).sort()).toEqual([
      'Mitte',
      'Prenzlauer Berg',
    ])
    expect(getGeoJsonBounds(neighborhoods)).toEqual({
      west: 13.36586033,
      south: 52.50403797,
      east: 13.47210727,
      north: 52.55858565,
    })
  })

  it('buffers visible map bounds for nearby shadows and excludes distant areas', () => {
    const region: Bounds = {
      west: 13.36586033,
      south: 52.50403797,
      east: 13.47210727,
      north: 52.55858565,
    }
    const viewport: Bounds = {
      west: 13.4,
      south: 52.52,
      east: 13.41,
      north: 52.53,
    }
    const query = getViewportQueryBounds(viewport, region)

    expect(query).not.toBeNull()
    expect(query!.west).toBeLessThan(viewport.west)
    expect(query!.east).toBeGreaterThan(viewport.east)
    expect(query!.south).toBeLessThan(viewport.south)
    expect(query!.north).toBeGreaterThan(viewport.north)
    expect(getViewportQueryBounds({
      west: 13.6,
      south: 52.6,
      east: 13.61,
      north: 52.61,
    }, region)).toBeNull()
  })
})
