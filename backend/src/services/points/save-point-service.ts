import type { MemoryCache } from '../../lib/cache.js'
import type { OohPointRepository } from '../../repositories/ooh-asset-repository.js'
import { type PreparePointService, type PreparationSources, loadPointSources } from './prepare-point-service.js'
import {
  SCREEN_POINT_PREPARED_METHOD,
  assetFromPreparedPoint,
  type PlayerPointData,
  buildScreenPointId,
  preparationUnavailableError,
  toPlayerPointData,
} from './screen-point-asset.js'

export interface SavePointInput {
  lat: number
  lon: number
  name: string
  campaign?: string | null
  /** Corredor escolhido entre os candidatos do Preview; sem valor, a ancoragem automática. */
  targetCorridorKey?: string
}

export interface SavePointDependencies {
  pointRepository: OohPointRepository
  preparePointService: PreparePointService
  cache: MemoryCache
  sourcesProvider: string
  sourcesTtlSeconds: number
  idFactory?: (name: string) => string
}

/**
 * Salva um ponto pela tela (B-38, docs/09 §5.4): roda o serviço único de preparação (B-32) no
 * local clicado, buscado ou digitado, com a via alvo escolhida, e grava o ponto como **rascunho**,
 * origem `tela`, revisão 1. Reaproveita as fontes já buscadas pelo Preview do mesmo local.
 */
export class SavePointService {
  constructor(private readonly deps: SavePointDependencies) {}

  async execute(input: SavePointInput): Promise<PlayerPointData> {
    let sources: PreparationSources
    try {
      sources = await loadPointSources(
        this.deps.preparePointService,
        {
          cache: this.deps.cache,
          provider: this.deps.sourcesProvider,
          ttlSeconds: this.deps.sourcesTtlSeconds,
        },
        input.lat,
        input.lon,
      )
    } catch (error) {
      throw preparationUnavailableError(error)
    }

    const prepared = this.deps.preparePointService.build(
      {
        lat: input.lat,
        lon: input.lon,
        targetCorridorKeys: input.targetCorridorKey ? [input.targetCorridorKey] : undefined,
      },
      sources,
    )
    const name = input.name.trim()
    const asset = assetFromPreparedPoint({
      id: (this.deps.idFactory ?? buildScreenPointId)(name),
      name,
      lat: input.lat,
      lon: input.lon,
      prepared,
    })

    const record = await this.deps.pointRepository.createDraft({
      asset,
      origin: 'tela',
      campaign: input.campaign?.trim() || null,
      method: SCREEN_POINT_PREPARED_METHOD,
    })
    return toPlayerPointData(record, asset)
  }
}
