import type { GeoSampaOccurrenceProvider } from '../providers/geosampa/geosampa-occurrence-provider.js'
import {
  SIGRC_LAYERS,
  type SigrcOccurrenceRepository,
} from '../repositories/sigrc-occurrence-repository.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

export interface CollectSigrcOccurrencesDependencies {
  provider: Pick<GeoSampaOccurrenceProvider, 'fetchLayer'>
  repository: SigrcOccurrenceRepository
}

/**
 * Cópias periódicas das camadas de ocorrência da Defesa Civil no GeoSampa (B-01), deduplicadas
 * por camada e `cd_identificador`. A camada aparenta manter só o ano corrente: o que não for
 * copiado agora não volta.
 */
export class CollectSigrcOccurrencesService implements CollectorTask {
  readonly source = 'sigrc-occurrences'

  constructor(private readonly deps: CollectSigrcOccurrencesDependencies) {}

  async execute(now: Date): Promise<CollectorResult> {
    const fetchedAt = now.toISOString()
    const parts: string[] = []
    let total = 0

    for (const layer of SIGRC_LAYERS) {
      const snapshot = await this.deps.provider.fetchLayer(layer)
      const summary = await this.deps.repository.saveSnapshot({
        layer,
        fetchedAt,
        numberMatched: snapshot.numberMatched,
        occurrences: snapshot.occurrences,
      })
      total += summary.featuresCount
      parts.push(`${layer}: ${summary.featuresCount} (${summary.newCount} novas)`)
    }

    return { itemsCount: total, message: `SIGRC: ${parts.join('; ')}` }
  }
}
