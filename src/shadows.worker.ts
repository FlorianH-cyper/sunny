import { makeShadowsGeoJson, type ShadowGeometry } from './shadows'

type WorkerRequest =
  | { type: 'set-data'; version: number; shadowParts: ShadowGeometry[] }
  | { type: 'calculate'; id: number; version: number; timestamp: number }

let shadowParts: ShadowGeometry[] = []
let dataVersion = 0

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type === 'set-data') {
    shadowParts = request.shadowParts
    dataVersion = request.version
    return
  }

  if (request.version !== dataVersion) return
  try {
    const geoJson = makeShadowsGeoJson(new Date(request.timestamp), shadowParts)
    self.postMessage({ id: request.id, geoJson })
  } catch (error) {
    self.postMessage({
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
