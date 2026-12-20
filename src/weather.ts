export type HourlyWeather = {
  time: string
  cloudCover: number | null
  directRadiation: number | null
  precipitation: number | null
}

type WeatherResponse = {
  hourly: {
    time: string[]
    cloud_cover: (number | null)[]
    direct_radiation: (number | null)[]
    precipitation: (number | null)[]
  }
}

function isNumberArray(value: unknown): value is (number | null)[] {
  return Array.isArray(value) &&
    value.every((item) => item === null || (typeof item === 'number' && Number.isFinite(item)))
}

function isWeatherResponse(payload: unknown): payload is WeatherResponse {
  if (typeof payload !== 'object' || payload === null || !('hourly' in payload)) return false
  const hourly = payload.hourly
  return typeof hourly === 'object' &&
    hourly !== null &&
    'time' in hourly &&
    Array.isArray(hourly.time) &&
    hourly.time.every((time) => typeof time === 'string') &&
    'cloud_cover' in hourly &&
    isNumberArray(hourly.cloud_cover) &&
    'direct_radiation' in hourly &&
    isNumberArray(hourly.direct_radiation) &&
    'precipitation' in hourly &&
    isNumberArray(hourly.precipitation) &&
    hourly.time.length === hourly.cloud_cover.length &&
    hourly.time.length === hourly.direct_radiation.length &&
    hourly.time.length === hourly.precipitation.length
}

export async function fetchHourlyWeather(
  latitude: number,
  longitude: number,
  signal: AbortSignal,
): Promise<HourlyWeather[]> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: 'cloud_cover,direct_radiation,precipitation',
    timezone: 'Europe/Berlin',
    past_days: '1',
    forecast_days: '7',
  }).toString()

  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Open-Meteo request failed (${response.status})`)
  }

  const payload: unknown = await response.json()
  if (!isWeatherResponse(payload)) {
    throw new Error('Open-Meteo returned incomplete hourly forecast data')
  }

  const { hourly } = payload
  return hourly.time.map((time, index) => ({
    time,
    cloudCover: hourly.cloud_cover![index],
    directRadiation: hourly.direct_radiation![index],
    precipitation: hourly.precipitation![index],
  }))
}

export function getWeatherOverlay(weather: HourlyWeather | null) {
  if (!weather) return { color: '#728297', opacity: 0 }

  const cloudFraction = Math.min(100, Math.max(0, weather.cloudCover ?? 0)) / 100
  const precipitation = Math.max(0, weather.precipitation ?? 0)
  const rainOpacity = precipitation >= 0.1
    ? Math.min(0.18, 0.08 + precipitation * 0.03)
    : 0
  return {
    color: precipitation >= 0.1 ? '#385675' : '#728297',
    opacity: Math.min(0.42, cloudFraction * 0.3 + rainOpacity),
  }
}

export function getWeatherForHour(
  forecast: HourlyWeather[],
  date: string,
  hour: number,
): HourlyWeather | null {
  const formattedHour = String(hour).padStart(2, '0')
  return forecast.find((entry) => entry.time === `${date}T${formattedHour}:00`) ?? null
}
