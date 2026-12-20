import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchHourlyWeather, getWeatherForHour, getWeatherOverlay } from '../src/weather'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Open-Meteo weather data', () => {
  it('requests hourly cloud cover and direct radiation in Berlin time', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hourly: {
          time: ['2026-12-20T12:00'],
          cloud_cover: [45],
          direct_radiation: [120],
          precipitation: [0],
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchHourlyWeather(52.525, 13.403, new AbortController().signal)

    const requestUrl = new URL(fetchMock.mock.calls[0][0] as URL)
    expect(requestUrl.hostname).toBe('api.open-meteo.com')
    expect(requestUrl.searchParams.get('hourly')).toBe(
      'cloud_cover,direct_radiation,precipitation',
    )
    expect(requestUrl.searchParams.get('timezone')).toBe('Europe/Berlin')
    expect(requestUrl.searchParams.get('latitude')).toBe('52.525')
  })

  it('returns the forecast matching the selected Berlin date and hour', () => {
    const forecast = [
      { time: '2026-12-20T12:00', cloudCover: 45, directRadiation: 120, precipitation: 0 },
      { time: '2026-12-20T13:00', cloudCover: 30, directRadiation: 180, precipitation: 0 },
    ]

    expect(getWeatherForHour(forecast, '2026-12-20', 13)).toEqual(forecast[1])
    expect(getWeatherForHour(forecast, '2026-12-21', 13)).toBeNull()
  })

  it('increases map tint with clouds and rain and leaves clear skies untinted', () => {
    const clear = getWeatherOverlay({
      time: '2026-12-20T12:00',
      cloudCover: 0,
      directRadiation: 300,
      precipitation: 0,
    })
    const cloudy = getWeatherOverlay({
      time: '2026-12-20T12:00',
      cloudCover: 80,
      directRadiation: 50,
      precipitation: 0,
    })
    const rainy = getWeatherOverlay({
      time: '2026-12-20T12:00',
      cloudCover: 80,
      directRadiation: 0,
      precipitation: 2,
    })

    expect(clear.opacity).toBe(0)
    expect(cloudy.opacity).toBeGreaterThan(0)
    expect(rainy.opacity).toBeGreaterThan(cloudy.opacity)
    expect(rainy.color).not.toBe(cloudy.color)
  })
})
