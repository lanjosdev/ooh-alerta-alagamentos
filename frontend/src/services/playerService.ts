import { getValidatedEnv } from '@/env'
import { apiClient, unwrapApiResponse } from '@/lib/api'
import type { ScenarioQueryParams } from '@/types/alerts'
import type { ApiResponse } from '@/types/api'
import type {
  PlayerAssetsData,
  PlayerGeocodeData,
  PlayerPointData,
  PlayerSceneData,
  PlayerTarget,
  SavePointInput,
  UpdatePointInput,
} from '@/types/player'

const PLAYER_SCENE_MIN_TIMEOUT_MS = 22_000
/** Salvar ou mudar o local prepara o ponto (Overpass da área avaliada): até dezenas de segundos. */
const PLAYER_POINT_PREPARATION_TIMEOUT_MS = 90_000

function compactPlayerScenarioParams(scenario?: ScenarioQueryParams): Record<string, string> {
  const params: Record<string, string> = {}

  if (scenario?.date) {
    params.date = scenario.date
  }

  if (scenario?.time) {
    params.time = scenario.time
  }

  if (scenario?.cgeDate) {
    params.cgeDate = scenario.cgeDate
  }

  if (scenario?.simulate) {
    params.simulate = scenario.simulate
  }

  return params
}

export const playerService = Object.freeze({
  async getAssets(scenario?: ScenarioQueryParams): Promise<PlayerAssetsData> {
    const response = await apiClient.get<ApiResponse<PlayerAssetsData>>('/player/assets', {
      params: compactPlayerScenarioParams(scenario),
    })
    return unwrapApiResponse(response)
  },

  async geocodeAddress(query: string): Promise<PlayerGeocodeData> {
    const response = await apiClient.get<ApiResponse<PlayerGeocodeData>>('/player/geocode', {
      params: { q: query.trim() },
    })
    return unwrapApiResponse(response)
  },

  async getScene(target: PlayerTarget, scenario?: ScenarioQueryParams): Promise<PlayerSceneData> {
    const scenarioParams = compactPlayerScenarioParams(scenario)
    const params: Record<string, string | number> =
      target.kind === 'asset'
        ? { assetId: target.assetId, ...scenarioParams }
        : { lat: target.lat, lon: target.lon, ...scenarioParams }

    const timeout = Math.max(getValidatedEnv().VITE_API_TIMEOUT_MS, PLAYER_SCENE_MIN_TIMEOUT_MS)
    const response = await apiClient.get<ApiResponse<PlayerSceneData>>('/player/scene', {
      params,
      timeout,
    })
    return unwrapApiResponse(response)
  },

  async savePoint(input: SavePointInput): Promise<PlayerPointData> {
    const response = await apiClient.post<ApiResponse<PlayerPointData>>('/player/points', input, {
      timeout: Math.max(getValidatedEnv().VITE_API_TIMEOUT_MS, PLAYER_POINT_PREPARATION_TIMEOUT_MS),
    })
    return unwrapApiResponse(response)
  },

  async updatePoint(id: string, input: UpdatePointInput): Promise<PlayerPointData> {
    const response = await apiClient.patch<ApiResponse<PlayerPointData>>(
      `/player/points/${encodeURIComponent(id)}`,
      input,
      {
        timeout: Math.max(
          getValidatedEnv().VITE_API_TIMEOUT_MS,
          PLAYER_POINT_PREPARATION_TIMEOUT_MS,
        ),
      },
    )
    return unwrapApiResponse(response)
  },

  async archivePoint(id: string): Promise<PlayerPointData> {
    const response = await apiClient.delete<ApiResponse<PlayerPointData>>(
      `/player/points/${encodeURIComponent(id)}`,
    )
    return unwrapApiResponse(response)
  },

  buildSceneEndpointUrl(target: PlayerTarget, scenario?: ScenarioQueryParams): string {
    const baseUrl = getValidatedEnv().VITE_API_BASE_URL.replace(/\/+$/, '')
    const searchParams = new URLSearchParams()

    if (target.kind === 'asset') {
      searchParams.set('assetId', target.assetId)
    } else {
      searchParams.set('lat', String(target.lat))
      searchParams.set('lon', String(target.lon))
    }

    for (const [key, value] of Object.entries(compactPlayerScenarioParams(scenario))) {
      searchParams.set(key, value)
    }

    return `${baseUrl}/player/scene?${searchParams.toString()}`
  },
})
