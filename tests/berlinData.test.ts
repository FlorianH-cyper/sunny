import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import {
  BuildingDataCache,
  getBuildingDataTiles,
  getDynamicShadowBuffer,
  getGeoJsonBounds,
  getViewportQueryBounds,
  type Bounds,
} from '../src/berlinData'

const neighborhoods = JSON.parse(
  readFileSync(new URL('../public/data/berlin-neighborhoods.geojson', import.meta.url), 'utf8'),
) as FeatureCollection

describe('Berlin neighborhood coverage', () => {
  it('uses the official Berlin-wide neighborhood boundaries', () => {
    const names = neighborhoods.features.map((feature) => feature.properties?.nam)
    expect(neighborhoods.features).toHaveLength(97)
    expect(names).toContain('Mitte')
    expect(names).toContain('Prenzlauer Berg')
    expect(names).toContain('Neukölln')
    expect(names).toContain('Charlottenburg')

    const bounds = getGeoJsonBounds(neighborhoods)
    expect(bounds.west).toBeGreaterThanOrEqual(13)
    expect(bounds.south).toBeGreaterThanOrEqual(52)
    expect(bounds.east).toBeLessThan(14)
    expect(bounds.north).toBeLessThan(53)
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

describe('Building data tile cache', () => {
  it('grows the shadow buffer at low sun angles but caps it', () => {
    expect(getDynamicShadowBuffer(45)).toBe(250)
    expect(getDynamicShadowBuffer(5)).toBe(343)
    expect(getDynamicShadowBuffer(1)).toBe(1719)
    expect(getDynamicShadowBuffer(0)).toBe(250)
    expect(getDynamicShadowBuffer(-5)).toBe(250)
    expect(getDynamicShadowBuffer(Number.NaN)).toBe(2000)
  })

  it('creates stable, covering tiles for repeated viewport bounds', () => {
    const viewport: Bounds = {
      west: 13.4,
      south: 52.52,
      east: 13.41,
      north: 52.53,
    }
    const first = getBuildingDataTiles(viewport)
    const second = getBuildingDataTiles(viewport)

    expect(first).not.toHaveLength(0)
    expect(second.map((tile) => tile.key)).toEqual(first.map((tile) => tile.key))
    expect(Math.min(...first.map((tile) => tile.bounds.west))).toBeLessThanOrEqual(viewport.west)
    expect(Math.max(...first.map((tile) => tile.bounds.east))).toBeGreaterThanOrEqual(viewport.east)
    expect(Math.min(...first.map((tile) => tile.bounds.south))).toBeLessThanOrEqual(viewport.south)
    expect(Math.max(...first.map((tile) => tile.bounds.north))).toBeGreaterThanOrEqual(viewport.north)
  })

  it('reuses a fetched tile instead of repeating the WFS request', async () => {
    let fetchCount = 0
    const cache = new BuildingDataCache(async () => {
      fetchCount += 1
      return {
        status: 'ready',
        data: { buildings: [], shadowParts: [] },
      }
    })
    const bounds: Bounds = {
      west: 13.4,
      south: 52.52,
      east: 13.41,
      north: 52.53,
    }

    await cache.get('13:52', bounds)
    await cache.get('13:52', bounds)

    expect(fetchCount).toBe(1)
  })
})
