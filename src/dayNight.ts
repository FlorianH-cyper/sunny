export type DayNightTheme = {
  skyColor: string
  horizonColor: string
  fogColor: string
  buildingColor: string
  focusBuildingColor: string
  shadowColor: string
  lightColor: string
  lightIntensity: number
  lightAzimuth: number
  lightPolarAngle: number
  nightOverlayOpacity: number
}

const NIGHT_COLORS = {
  sky: '#101827',
  horizon: '#45354a',
  fog: '#1b2639',
  building: '#536078',
  focusBuilding: '#94634e',
  shadow: '#151923',
  light: '#8797ba',
}

const DAY_COLORS = {
  sky: '#83c4f2',
  horizon: '#f0d4ad',
  fog: '#d9eaf2',
  building: '#d99a32',
  focusBuilding: '#df7447',
  shadow: '#454852',
  light: '#fff2d6',
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function smoothstep(value: number) {
  return value * value * (3 - 2 * value)
}

function blendColor(night: string, day: string, amount: number) {
  const nightValue = Number.parseInt(night.slice(1), 16)
  const dayValue = Number.parseInt(day.slice(1), 16)
  const channels = [16, 8, 0].map((shift) => {
    const from = (nightValue >> shift) & 0xff
    const to = (dayValue >> shift) & 0xff
    return Math.round(from + (to - from) * amount).toString(16).padStart(2, '0')
  })
  return `#${channels.join('')}`
}

export function getDayNightTheme(sunAltitudeRadians: number, sunAzimuthRadians: number): DayNightTheme {
  const sunAltitudeDegrees = sunAltitudeRadians * 180 / Math.PI
  const sunAzimuthDegrees = sunAzimuthRadians * 180 / Math.PI
  const daylight = smoothstep(clamp((sunAltitudeDegrees + 8) / 16, 0, 1))
  const blend = (night: string, day: string) => blendColor(night, day, daylight)

  return {
    skyColor: blend(NIGHT_COLORS.sky, DAY_COLORS.sky),
    horizonColor: blend(NIGHT_COLORS.horizon, DAY_COLORS.horizon),
    fogColor: blend(NIGHT_COLORS.fog, DAY_COLORS.fog),
    buildingColor: blend(NIGHT_COLORS.building, DAY_COLORS.building),
    focusBuildingColor: blend(NIGHT_COLORS.focusBuilding, DAY_COLORS.focusBuilding),
    shadowColor: blend(NIGHT_COLORS.shadow, DAY_COLORS.shadow),
    lightColor: blend(NIGHT_COLORS.light, DAY_COLORS.light),
    lightIntensity: 0.22 + daylight * 0.68,
    lightAzimuth: (sunAzimuthDegrees + 180 + 360) % 360,
    lightPolarAngle: clamp(90 - sunAltitudeDegrees, 20, 85),
    nightOverlayOpacity: (1 - daylight) * 0.55,
  }
}
