import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchHourlyWeather, getWeatherForHour } from '../src/weather'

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
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchHourlyWeather(52.525, 13.403, new AbortController().signal)

    const requestUrl = new URL(fetchMock.mock.calls[0][0] as URL)
    expect(requestUrl.hostname).toBe('api.open-meteo.com')
    expect(requestUrl.searchParams.get('hourly')).toBe('cloud_cover,direct_radiation')
    expect(requestUrl.searchParams.get('timezone')).toBe('Europe/Berlin')
    expect(requestUrl.searchParams.get('latitude')).toBe('52.525')
  })

  it('returns the forecast matching the selected Berlin date and hour', () => {
    const forecast = [
      { time: '2026-12-20T12:00', cloudCover: 45, directRadiation: 120 },
      { time: '2026-12-20T13:00', cloudCover: 30, directRadiation: 180 },
    ]

    expect(getWeatherForHour(forecast, '2026-12-20', 13)).toEqual(forecast[1])
    expect(getWeatherForHour(forecast, '2026-12-21', 13)).toBeNull()
  })
})
