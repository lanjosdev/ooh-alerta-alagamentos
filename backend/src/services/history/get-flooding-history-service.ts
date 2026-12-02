import type {
  FloodHistoryRepository,
  HistoryPeriod,
  PointHistoryQuality,
} from '../../repositories/flood-history-repository.js'
import type { HistoricalWeightRepository } from '../../repositories/historical-weight-repository.js'
import type { OohAssetRepository } from '../../repositories/ooh-asset-repository.js'
import { ApplicationError, NotFoundError } from '../../utils/application-error.js'
import { isChronicSegment } from './historical-weight.js'
import { buildPointsFingerprint } from './locate-historical-occurrences-service.js'

/** Ressalva obrigatória da base histórica (docs/08 §5.1). */
export const FLOODING_HISTORY_NOTICE =
  'Ausência de registro não significa que a via nunca alagou: o CGE só registra os pontos que monitora, e há subnotificação.'

/** Atribuição das fontes (docs/08 §7.1, B-50). */
export const FLOODING_HISTORY_ATTRIBUTION =
  'Dados de alagamentos: CGE — Centro de Gerenciamento de Emergências Climáticas (Prefeitura de São Paulo). Ocorrências: GeoSampa / Prefeitura de São Paulo (Defesa Civil/SIGRC), licença CC BY-SA 4.0.'

export interface FloodingHistoryQuality {
  trecho: number
  aproximada: number
  /** aproximadas ÷ (trecho + aproximadas); `null` sem ocorrência na área. */
  notLocatedRate: number | null
}

export interface FloodingHistorySegment {
  segmentId: string
  streetName: string
  role: 'alvo' | 'vizinho' | null
  distanceMeters: number | null
  inFrame: boolean | null
  coordinates: Array<[number, number]>
  floodDays: number
  impassableDays: number
  cgeDays: number
  sigrcDays: number
  lastDate: string
  /** Trecho crônico: ≥ 3 dias com alagamento em 5 anos, qualquer que seja o período (B-17). */
  chronic: boolean
}

export interface FloodingHistoryStreet {
  street: string
  floodDays: number
  impassableDays: number
  lastDate: string
}

export interface FloodingHistoryPoint {
  pointId: string
  name: string
  quality: FloodingHistoryQuality
  /** Peso histórico calculado (B-17); `null` antes da primeira agregação. */
  historicalRiskWeight: number | null
  /** Trechos crônicos do ponto (5 anos). */
  chronicSegments: number
  segments: FloodingHistorySegment[]
  /** Ocorrências sem posição (localização aproximada), por via. */
  approximateStreets: FloodingHistoryStreet[]
}

export interface FloodingHistoryData {
  period: HistoryPeriod
  referenceDate: string | null
  generatedAt: string | null
  /** A agregação usou outro conjunto de pontos preparados: rode `npm run history:aggregate`. */
  stale: boolean
  coverage: { from: string | null; to: string | null; missingDays: number } | null
  quality: FloodingHistoryQuality
  notice: string
  attribution: string
  points: FloodingHistoryPoint[]
}

function toQuality(trecho: number, aproximada: number): FloodingHistoryQuality {
  const total = trecho + aproximada
  return {
    trecho,
    aproximada,
    notLocatedRate: total === 0 ? null : Math.round((aproximada / total) * 1_000) / 1_000,
  }
}

export interface GetFloodingHistoryDependencies {
  /** `null` quando a API roda sem a camada de armazenamento. */
  floodHistoryRepository: FloodHistoryRepository | null
  oohAssetRepository: OohAssetRepository
  historicalWeightRepository?: HistoricalWeightRepository | null
}

/** Histórico de alagamentos por trecho dos pontos preparados (B-15). Só leitura. */
export class GetFloodingHistoryService {
  constructor(private readonly deps: GetFloodingHistoryDependencies) {}

  async execute(input: { period: HistoryPeriod; pointId?: string }): Promise<FloodingHistoryData> {
    const repository = this.deps.floodHistoryRepository
    if (!repository) {
      throw new ApplicationError('Base histórica indisponível: a API está sem armazenamento', 503)
    }

    const assets = (await this.deps.oohAssetRepository.listAll()).filter((asset) => asset.preparation)
    if (input.pointId && !assets.some((asset) => asset.id === input.pointId)) {
      throw new NotFoundError(`Ponto '${input.pointId}' não encontrado`)
    }
    const selected = input.pointId ? assets.filter((asset) => asset.id === input.pointId) : assets

    const filter = { period: input.period, pointId: input.pointId }
    const [aggregation, segments, segments5y, streets, quality, weights] = await Promise.all([
      repository.getAggregation(),
      repository.listSegments(filter),
      repository.listSegments({ period: '5y', pointId: input.pointId }),
      repository.listStreets(filter),
      repository.listQuality(filter),
      this.deps.historicalWeightRepository?.listAll() ?? Promise.resolve([]),
    ])
    const qualityByPoint = new Map<string, PointHistoryQuality>(quality.map((row) => [row.pointId, row]))
    const chronicKeys = new Set(
      segments5y
        .filter((row) => isChronicSegment(row.floodDays))
        .map((row) => `${row.pointId}|${row.segmentId}`),
    )
    const pointWeights = new Map(
      weights.filter((entry) => entry.scope === 'ponto').map((entry) => [entry.subjectId, entry.weight]),
    )

    const points: FloodingHistoryPoint[] = selected.map((asset) => {
      const roadsById = new Map(asset.roads.flatMap((road) => (road.segmentId ? [[road.segmentId, road] as const] : [])))
      const pointQuality = qualityByPoint.get(asset.id)
      return {
        pointId: asset.id,
        name: asset.name,
        quality: toQuality(pointQuality?.trecho ?? 0, pointQuality?.aproximada ?? 0),
        historicalRiskWeight: pointWeights.get(asset.id) ?? null,
        chronicSegments: [...chronicKeys].filter((key) => key.startsWith(`${asset.id}|`)).length,
        segments: segments
          .filter((row) => row.pointId === asset.id)
          .flatMap((row) => {
            const road = roadsById.get(row.segmentId)
            if (!road) {
              return []
            }
            return [
              {
                segmentId: row.segmentId,
                streetName: road.streetName,
                role: road.role ?? null,
                distanceMeters: road.distanceMeters ?? null,
                inFrame: road.inFrame ?? null,
                coordinates: road.coordinates.map(([lon, lat]): [number, number] => [lon, lat]),
                floodDays: row.floodDays,
                impassableDays: row.impassableDays,
                cgeDays: row.cgeDays,
                sigrcDays: row.sigrcDays,
                lastDate: row.lastDate,
                chronic: chronicKeys.has(`${asset.id}|${row.segmentId}`),
              },
            ]
          }),
        approximateStreets: streets
          .filter((row) => row.pointId === asset.id)
          .map((row) => ({
            street: row.street,
            floodDays: row.floodDays,
            impassableDays: row.impassableDays,
            lastDate: row.lastDate,
          })),
      }
    })

    const totals = points.reduce(
      (sum, point) => ({ trecho: sum.trecho + point.quality.trecho, aproximada: sum.aproximada + point.quality.aproximada }),
      { trecho: 0, aproximada: 0 },
    )

    return {
      period: input.period,
      referenceDate: aggregation?.referenceDate ?? null,
      generatedAt: aggregation?.computedAt ?? null,
      stale: aggregation !== null && aggregation.pointsFingerprint !== buildPointsFingerprint(assets),
      coverage: aggregation
        ? { from: aggregation.coverageFrom, to: aggregation.coverageTo, missingDays: aggregation.missingDays }
        : null,
      quality: toQuality(totals.trecho, totals.aproximada),
      notice: FLOODING_HISTORY_NOTICE,
      attribution: FLOODING_HISTORY_ATTRIBUTION,
      points,
    }
  }
}
