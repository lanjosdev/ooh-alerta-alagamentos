import { type LonLat, pointToLineDistanceMeters } from '../../utils/geometry.js'
import { resolveStreetCorridorKey } from '../../utils/street-aliases.js'

/** Até esta distância (m) da linha, o encaixe na via alvo é confiável (mesmo critério dos 7 pontos). */
export const TARGET_CORRIDOR_OK_DISTANCE_METERS = 30
/** Entre o limite `ok` e este (m), há via alvo, mas o encaixe é incerto e pede revisão. */
export const TARGET_CORRIDOR_MAX_DISTANCE_METERS = 150

export type TargetCorridorConfidence = 'ok' | 'incerto' | 'sem_via'

/** Trecho mínimo para ancorar: nome, tipo OSM e linha `[lon, lat]`. */
export interface AnchorRoadSegment {
  streetName: string
  highway: string
  coordinates: readonly LonLat[]
}

export interface TargetCorridorCandidate {
  /** Nome exibível (o do trecho mais próximo desse corredor). */
  corridorName: string
  /** Chave normalizada do corredor (`resolveStreetCorridorKey`). */
  corridorKey: string
  /** Menor distância (m) do ponto até um trecho desse corredor. */
  distanceMeters: number
}

export interface TargetCorridorAnchor {
  corridorName: string | null
  corridorKey: string | null
  /** Distância (m) até a via alvo; `null` quando não há via com nome na cena. */
  distanceMeters: number | null
  confidence: TargetCorridorConfidence
  /** Corredores com nome a até `TARGET_CORRIDOR_MAX_DISTANCE_METERS`, do mais próximo ao mais distante. */
  candidates: TargetCorridorCandidate[]
}

const UNNAMED_STREET_PATTERN = /^via sem nome$/i

/**
 * Chave de corredor de um trecho elegível para via alvo, ou `null` quando ele não pode ser via
 * alvo: sem nome / "Via sem nome" (inclui alças `*_link` sem nome) ou `highway=service`.
 */
export function corridorKeyForSegment(segment: Pick<AnchorRoadSegment, 'streetName' | 'highway'>): string | null {
  const name = segment.streetName.trim()
  if (!name || UNNAMED_STREET_PATTERN.test(name) || segment.highway === 'service') {
    return null
  }
  const key = resolveStreetCorridorKey(name)
  return key || null
}

/**
 * Ancora um ponto na via alvo (B-08, docs/09 §4 etapa 2): escolhe o corredor com nome mais próximo
 * **pela distância até a linha** e agrupa as pistas desse corredor (mesma chave normalizada ou do
 * mesmo grupo de apelidos). Função pura, usada pelo clique livre e, depois, pela preparação de pontos.
 */
export function anchorTargetCorridor(
  segments: readonly AnchorRoadSegment[],
  lat: number,
  lon: number,
): TargetCorridorAnchor {
  const byKey = new Map<string, TargetCorridorCandidate>()

  for (const segment of segments) {
    const corridorKey = corridorKeyForSegment(segment)
    if (!corridorKey) {
      continue
    }
    const distanceMeters = pointToLineDistanceMeters(lat, lon, segment.coordinates)
    const current = byKey.get(corridorKey)
    if (!current || distanceMeters < current.distanceMeters) {
      byKey.set(corridorKey, {
        corridorName: segment.streetName.trim(),
        corridorKey,
        distanceMeters,
      })
    }
  }

  const ranked = [...byKey.values()].sort((a, b) => a.distanceMeters - b.distanceMeters)
  const nearest = ranked[0]
  const candidates = ranked
    .filter((candidate) => candidate.distanceMeters <= TARGET_CORRIDOR_MAX_DISTANCE_METERS)
    .map((candidate) => ({
      ...candidate,
      distanceMeters: Math.round(candidate.distanceMeters * 10) / 10,
    }))

  if (!nearest || nearest.distanceMeters > TARGET_CORRIDOR_MAX_DISTANCE_METERS) {
    return {
      corridorName: null,
      corridorKey: null,
      distanceMeters: nearest ? Math.round(nearest.distanceMeters * 10) / 10 : null,
      confidence: 'sem_via',
      candidates,
    }
  }

  return {
    corridorName: nearest.corridorName,
    corridorKey: nearest.corridorKey,
    distanceMeters: Math.round(nearest.distanceMeters * 10) / 10,
    confidence: nearest.distanceMeters <= TARGET_CORRIDOR_OK_DISTANCE_METERS ? 'ok' : 'incerto',
    candidates,
  }
}

/** Marca como `isPrimaryCorridor` todas as pistas do corredor ancorado (nenhuma em `sem_via`). */
export function markTargetCorridor<T extends AnchorRoadSegment>(
  segments: readonly T[],
  anchor: TargetCorridorAnchor,
): Array<T & { isPrimaryCorridor: boolean }> {
  return segments.map((segment) => ({
    ...segment,
    isPrimaryCorridor:
      anchor.corridorKey !== null && corridorKeyForSegment(segment) === anchor.corridorKey,
  }))
}
