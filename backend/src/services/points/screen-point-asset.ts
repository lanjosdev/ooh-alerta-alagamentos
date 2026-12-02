import { randomUUID } from 'node:crypto'
import type {
  OohAsset,
  OohPointRecord,
  OohPointRepository,
  PreparedTargetCorridor,
} from '../../repositories/ooh-asset-repository.js'
import { ApplicationError, NotFoundError } from '../../utils/application-error.js'
import type { PreparedPoint } from './prepare-point-service.js'

/** Método gravado nas revisões de pontos salvos ou editados pela tela (B-38). */
export const SCREEN_POINT_PREPARED_METHOD = 'tela-servico-preparacao-v1'
export const SCREEN_POINT_EDIT_METHOD = 'tela-edicao-cadastro'

const OUTSIDE_CAPITAL_ZONE = 'Fora da Capital'
const UNKNOWN_NEIGHBORHOOD = 'Não informado'

/** Id estável em kebab-case a partir do nome, com sufixo curto para não colidir. */
export function buildScreenPointId(name: string, suffix: string = randomUUID().slice(0, 6)): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return `${slug || 'ponto'}-${suffix}`
}

/**
 * Monta o ponto (`OohAsset`) a partir da preparação do serviço único (B-32). Exige vias: sem elas
 * não há via alvo nem trechos a avaliar.
 */
export function assetFromPreparedPoint(input: {
  id: string
  name: string
  lat: number
  lon: number
  prepared: PreparedPoint
}): OohAsset {
  const { prepared } = input
  if (prepared.roads.length === 0) {
    throw new ApplicationError(
      'Nenhuma via com nome foi encontrada na área deste ponto. Escolha outro local.',
      422,
    )
  }
  const corridorName = prepared.preparation.targetCorridor.corridorName ?? input.name
  return {
    id: input.id,
    name: input.name,
    corridorName,
    neighborhood: prepared.cgeStation?.name ?? UNKNOWN_NEIGHBORHOOD,
    zone: prepared.cgeStation?.zone ?? OUTSIDE_CAPITAL_ZONE,
    latitude: input.lat,
    longitude: input.lon,
    camera: prepared.camera,
    aliases: [corridorName],
    roads: prepared.roads,
    preparation: prepared.preparation,
  }
}

/** Erro amigável quando as fontes externas não respondem na preparação. */
export function preparationUnavailableError(error: unknown): ApplicationError {
  const detail = error instanceof Error ? error.message : String(error)
  return new ApplicationError(
    `Não foi possível preparar o ponto agora (vias indisponíveis: ${detail}). Tente novamente em instantes.`,
    503,
  )
}

/** Só pontos salvos pela tela e não arquivados podem ser editados ou arquivados por aqui. */
export async function requireEditableRecord(
  repository: OohPointRepository,
  id: string,
): Promise<OohPointRecord> {
  const record = await repository.findRecord(id)
  if (!record || record.archivedAt) {
    throw new NotFoundError(`Ponto OOH '${id}' não encontrado`)
  }
  if (record.origin !== 'tela') {
    throw new ApplicationError(
      'Este ponto é protegido: só pontos salvos pela tela podem ser editados ou arquivados.',
      403,
    )
  }
  return record
}

/** Resposta das rotas de ponto (B-38): cadastro + local e via alvo da revisão corrente. */
export interface PlayerPointData {
  id: string
  name: string
  status: OohPointRecord['status']
  origin: OohPointRecord['origin']
  campaign: string | null
  currentRevision: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  /** `null` depois de arquivado (o ponto sai das leituras). */
  latitude: number | null
  longitude: number | null
  corridorName: string | null
  targetCorridor: PreparedTargetCorridor | null
}

export function toPlayerPointData(record: OohPointRecord, asset: OohAsset | null): PlayerPointData {
  return {
    ...record,
    latitude: asset?.latitude ?? null,
    longitude: asset?.longitude ?? null,
    corridorName: asset?.corridorName ?? null,
    targetCorridor: asset?.preparation?.targetCorridor ?? null,
  }
}
