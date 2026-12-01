import type { MemoryCache } from '../../lib/cache.js'
import type { OohPointRepository } from '../../repositories/ooh-asset-repository.js'
import { BadRequestError, NotFoundError } from '../../utils/application-error.js'
import { type PreparePointService, type PreparationSources, loadPointSources } from './prepare-point-service.js'
import {
  SCREEN_POINT_EDIT_METHOD,
  SCREEN_POINT_PREPARED_METHOD,
  assetFromPreparedPoint,
  type PlayerPointData,
  preparationUnavailableError,
  requireEditableRecord,
  toPlayerPointData,
} from './screen-point-asset.js'

export interface UpdatePointInput {
  name?: string
  /** `null` remove a campanha; sem valor, mantém. */
  campaign?: string | null
  /** Novas coordenadas: preparam o ponto de novo (via alvo escolhida de novo). */
  lat?: number
  lon?: number
  targetCorridorKey?: string
}

export interface UpdateScreenPointDependencies {
  pointRepository: OohPointRepository
  preparePointService: PreparePointService
  cache: MemoryCache
  sourcesProvider: string
  sourcesTtlSeconds: number
}

/**
 * Edição mínima de um ponto salvo pela tela (B-38). Nome e campanha geram uma nova revisão sem
 * preparar de novo; novas coordenadas rodam o serviço de preparação (B-32) e pedem a via alvo de
 * novo. Via alvo e câmera sem mudar o local, revisão e publicação ficam para o B-33.
 */
export class UpdateScreenPointService {
  constructor(private readonly deps: UpdateScreenPointDependencies) {}

  async execute(id: string, input: UpdatePointInput): Promise<PlayerPointData> {
    const { pointRepository } = this.deps
    const record = await requireEditableRecord(pointRepository, id)
    const current = await pointRepository.findById(id)
    if (!current) {
      throw new NotFoundError(`Ponto OOH '${id}' não encontrado`)
    }

    const movesPoint = input.lat !== undefined || input.lon !== undefined
    if (movesPoint && (input.lat === undefined || input.lon === undefined)) {
      throw new BadRequestError('Informe latitude e longitude juntas para mudar o local do ponto.')
    }
    if (!movesPoint && input.targetCorridorKey !== undefined) {
      throw new BadRequestError('A via alvo só pode ser escolhida de novo ao mudar o local do ponto.')
    }

    const name = input.name?.trim() || current.name
    const campaign = input.campaign === undefined ? record.campaign : input.campaign?.trim() || null
    const nothingChanged =
      !movesPoint && name === current.name && campaign === record.campaign
    if (nothingChanged) {
      return toPlayerPointData(record, current)
    }

    if (movesPoint && input.lat !== undefined && input.lon !== undefined) {
      const lat = input.lat
      const lon = input.lon
      let sources: PreparationSources
      try {
        sources = await loadPointSources(
          this.deps.preparePointService,
          {
            cache: this.deps.cache,
            provider: this.deps.sourcesProvider,
            ttlSeconds: this.deps.sourcesTtlSeconds,
          },
          lat,
          lon,
        )
      } catch (error) {
        throw preparationUnavailableError(error)
      }
      const prepared = this.deps.preparePointService.build(
        {
          lat,
          lon,
          targetCorridorKeys: input.targetCorridorKey ? [input.targetCorridorKey] : undefined,
        },
        sources,
      )
      const asset = assetFromPreparedPoint({ id, name, lat, lon, prepared })
      const updated = await pointRepository.addRevision({
        id,
        asset,
        campaign,
        method: SCREEN_POINT_PREPARED_METHOD,
      })
      return toPlayerPointData(updated, asset)
    }

    const asset = { ...current, name }
    const updated = await pointRepository.addRevision({
      id,
      asset,
      campaign,
      method: SCREEN_POINT_EDIT_METHOD,
    })
    return toPlayerPointData(updated, asset)
  }
}
