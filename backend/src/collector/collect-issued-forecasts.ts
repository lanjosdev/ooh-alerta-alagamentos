import type { ForecastProvider } from '../providers/forecast-provider.js'
import type { IssuedForecastRepository } from '../repositories/issued-forecast-repository.js'
import type { OohAssetRepository } from '../repositories/ooh-asset-repository.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface CollectIssuedForecastsDependencies {
  forecastProvider: Pick<ForecastProvider, 'getHourlyForecast'>
  assetRepository: OohAssetRepository
  repository: IssuedForecastRepository
}

/**
 * Previsão como foi emitida, de hora em hora, para todos os pontos salvos não arquivados (curados e
 * da tela; B-53), que entram ou saem no ciclo seguinte ao cadastro ou ao arquivamento. O replay usa a série
 * histórica "colada", que não mostra o que o modelo previa horas antes; esta coleta permite
 * medir a antecedência real na calibração (B-42).
 */
export class CollectIssuedForecastsService implements CollectorTask {
  readonly source = 'issued-forecasts'

  constructor(private readonly deps: CollectIssuedForecastsDependencies) {}

  async execute(now: Date): Promise<CollectorResult> {
    const assets = await this.deps.assetRepository.listAll()
    const issuedAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString()
    const failures: string[] = []
    let saved = 0

    for (const asset of assets) {
      try {
        const forecast = await this.deps.forecastProvider.getHourlyForecast(
          asset.latitude,
          asset.longitude,
          now,
        )
        await this.deps.repository.saveForecast({
          assetId: asset.id,
          latitude: asset.latitude,
          longitude: asset.longitude,
          issuedAt,
          forecast,
        })
        saved += 1
      } catch (error) {
        failures.push(`${asset.id}: ${toErrorMessage(error)}`)
      }
    }

    if (assets.length > 0 && saved === 0) {
      throw new Error(`Nenhuma previsão obtida (${failures.join('; ')})`)
    }

    const failureNote = failures.length > 0 ? `; falhas: ${failures.join('; ')}` : ''
    return { itemsCount: saved, message: `Previsões emitidas: ${saved}/${assets.length}${failureNote}` }
  }
}
