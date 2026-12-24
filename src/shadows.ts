import type { FeatureCollection, MultiPolygon } from 'geojson'
import { union as unionPolygons, type Polygon as ClippingPolygon } from 'polygon-clipping'
import * as SunCalc from 'suncalc'

export type Position = [number, number]

export type ShadowGeometry = {
  height: number
  rings: Position[][]
}

export const MAP_FOCUS: Position = [13.418984, 52.531312]

export function radians(degrees: number) {
  return degrees * Math.PI / 180
}

function degrees(radiansValue: number) {
  return radiansValue * 180 / Math.PI
}

export function getShadowBearingDegrees(sunAzimuthRadians: number) {
  return (degrees(sunAzimuthRadians) + 360) % 360
}

function movePoint(point: Position, bearingDegrees: number, distanceMeters: number): Position {
  const earthRadius = 6378137
  const latitude = radians(point[1])
  const longitude = radians(point[0])
  const angularDistance = distanceMeters / earthRadius
  const bearing = radians(bearingDegrees)

  const destinationLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angularDistance) +
    Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearing),
  )
  const destinationLongitude = longitude + Math.atan2(
    Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitude),
    Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(destinationLatitude),
  )

  return [((degrees(destinationLongitude) + 540) % 360) - 180, degrees(destinationLatitude)]
}

export function makeShadowsGeoJson(
  date: Date,
  shadowParts: ShadowGeometry[],
): FeatureCollection<MultiPolygon> {
  const position = SunCalc.getPosition(date, MAP_FOCUS[1], MAP_FOCUS[0])
  if (position.altitude <= 0) return { type: 'FeatureCollection', features: [] }

  const shadowBearing = getShadowBearingDegrees(position.azimuth)
  const shadowPolygons: ClippingPolygon[] = []

  for (const part of shadowParts) {
    if (part.rings.length === 0 || part.rings[0].length < 4) continue
    const shadowLength = part.height / Math.tan(radians(position.altitude))
    const translatedRings = part.rings.map((ring) =>
      ring.map((point) => movePoint(point, shadowBearing, shadowLength)),
    )

    const partPolygons: ClippingPolygon[] = [part.rings, translatedRings]
    for (let ringIndex = 0; ringIndex < part.rings.length; ringIndex += 1) {
      const ring = part.rings[ringIndex]
      const translated = translatedRings[ringIndex]
      for (let index = 0; index < ring.length - 1; index += 1) {
        const side: Position[] = [
          ring[index],
          ring[index + 1],
          translated[index + 1],
          translated[index],
          ring[index],
        ]
        partPolygons.push([side])
      }
    }

    // Keep unions per component; a global union fails on dense overlapping shadows.
    shadowPolygons.push(...unionPolygons(partPolygons[0], ...partPolygons.slice(1)))
  }

  if (shadowPolygons.length === 0) return { type: 'FeatureCollection', features: [] }
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: shadowPolygons,
      },
    }],
  }
}
