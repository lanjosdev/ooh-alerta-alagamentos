import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { normalizeRegionText } from '../../repositories/region-repository.js'
import { getBearingDegrees, getDistanceInMeters } from '../../utils/location.js'
import { normalizeStreetName, streetsMatch } from '../../utils/street-name.js'
import type {
  LiveOccurrenceLocation,
  LocatedFloodingPoint,
  SeverityLevel,
} from '../alerts/alert-types.js'
import { PROVISIONAL_PROXIMITY_RADIUS_METERS } from '../evidence/provisional-evidence-thresholds.js'
import { nearestSegmentId } from '../history/aggregate-flood-history.js'
import { locateCgeOccurrence, type PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import type { ChronicSegment, SceneSegment } from './probable-segments.js'

/**
 * Área de uma cena para localizar as ocorrências ao vivo (B-18/B-19). Mesma forma para o ponto
 * salvo e para o clique preparado, o que garante a paridade entre os dois.
 */
export interface SceneOccurrenceScope {
  /** Coordenada do local (ponto salvo ou clique). */
  latitude: number
  longitude: number
  /** Índice só com o ponto da cena (as vias da preparação). Vazio sem preparação. */
  roadIndex: PilotRoadIndex
  /**
   * Bairros do local no vocabulário do CGE: o próprio (estação CGE mais próxima) e os limítrofes
   * (bairros com ocorrências no trecho na área do ponto em 5 anos, DEC-11/DEC-22).
   */
  neighborhoods: readonly string[]
  /**
   * Sem preparação (vias da consulta rápida, sem `segmentId`): nomes das vias a até o raio. Uma
   * ocorrência casada por eles vale como aproximada, sem posição e sem mancha.
   */
  fallbackStreetNames: readonly string[]
  /** Trechos visíveis na peça (quadro fixo ou corredor alvo). */
  visibleSegmentIds: ReadonlySet<string>
  radiusMeters?: number
  /** Trechos da via alvo (papel `alvo`): primeiro critério da via citada no texto (DEC-14). */
  targetSegmentIds?: ReadonlySet<string>
  /** Nomes da via alvo e apelidos, para as ocorrências sem posição (aproximadas). */
  targetStreetNames?: readonly string[]
  /** Dias com alagamento em 5 anos por trecho (B-20); vazio sem base histórica. */
  segmentFloodDays?: ReadonlyMap<string, number>
  /** Trechos crônicos da cena, candidatos a provável (B-23); vazio sem base histórica. */
  chronicSegments?: readonly ChronicSegment[]
  /** Todos os trechos preparados da cena, com distância e visibilidade (simulação por trecho, B-45). */
  sceneSegments?: readonly SceneSegment[]
}

/** Ocorrência sem posição (aproximada, fora do piloto ou região). */
const NO_POSITION = {
  withinRadius: null,
  visible: null,
  position: null,
  bearingDegrees: null,
} as const

/** Teto por grau da ocorrência no trecho a até o raio: intransitável até CRÍTICO. */
function trechoCeiling(point: FloodingPoint): SeverityLevel {
  return point.passable ? 2 : 3
}

function splitNeighborhoods(value: string): string[] {
  return value
    .split('/')
    .map((part) => normalizeRegionText(part))
    .filter((part) => part.length > 0)
}

/** Bairro do CGE casa com um bairro do local (tolerante: "Sé / Centro" casa com "Sé"). */
export function neighborhoodMatches(neighborhood: string, scopeNeighborhoods: readonly string[]): boolean {
  const parts = splitNeighborhoods(neighborhood)
  if (parts.length === 0) {
    return false
  }
  return scopeNeighborhoods.some((candidate) =>
    splitNeighborhoods(candidate).some((part) => parts.includes(part)),
  )
}

function approximateLocation(point: FloodingPoint, scope: SceneOccurrenceScope): LiveOccurrenceLocation {
  // Aproximada (sem posição) no bairro do local ou num limítrofe: no máximo ATENÇÃO (DEC-11 revista
  // em 07/12/2026: até ALERTA gerava 3 falsos alarmes no replay, todos sem posição).
  const inNeighborhood = neighborhoodMatches(point.neighborhood, scope.neighborhoods)
  return {
    quality: 'aproximada',
    distanceMeters: null,
    segmentIds: [],
    ceiling: inNeighborhood ? 1 : 0,
    effect: inNeighborhood ? 'atencao' : 'tecnica',
    validity: 'vigente',
    ...NO_POSITION,
  }
}

function outsideLocation(): LiveOccurrenceLocation {
  return {
    quality: 'fora_do_piloto',
    distanceMeters: null,
    segmentIds: [],
    ceiling: 0,
    effect: 'tecnica',
    validity: 'vigente',
    ...NO_POSITION,
  }
}

/**
 * Localiza uma ocorrência ao vivo na área da cena com o localizador v3 (sem alterá-lo) e decide o
 * efeito pelo teto por localização (DEC-11):
 * - no trecho a até o raio: eleva até ALERTA (transitável) ou CRÍTICO (intransitável);
 * - no trecho fora do raio e visível (no quadro): no mínimo ATENÇÃO; fora do quadro, aba técnica;
 * - aproximada no bairro do local ou num limítrofe: no mínimo e no máximo ATENÇÃO;
 * - aproximada em outro bairro ou fora do piloto: só aba técnica.
 */
export function locateLiveOccurrence(point: FloodingPoint, scope: SceneOccurrenceScope): LiveOccurrenceLocation {
  const radius = scope.radiusMeters ?? PROVISIONAL_PROXIMITY_RADIUS_METERS
  const indexedPoint = scope.roadIndex.allPoints()[0]

  if (!indexedPoint) {
    const street = normalizeStreetName(point.street)
    const matches = scope.fallbackStreetNames.some((name) => streetsMatch(name, street))
    return matches ? approximateLocation(point, scope) : outsideLocation()
  }

  const location = locateCgeOccurrence(point, scope.roadIndex)
  if (location.quality === 'aproximada') {
    return approximateLocation(point, scope)
  }
  if (location.quality !== 'trecho' || location.latitude === null || location.longitude === null) {
    return outsideLocation()
  }

  const distanceMeters = Math.round(
    getDistanceInMeters(scope.latitude, scope.longitude, location.latitude, location.longitude),
  )
  const position = indexedPoint.projection.toPlanar([location.longitude, location.latitude])
  const segmentId = nearestSegmentId(scope.roadIndex.matchRoads(indexedPoint, point.street), position)
  const visible = segmentId !== null && scope.visibleSegmentIds.has(segmentId)
  // Posição e rumo (B-25): para o marcador no mapa e o indicador fora do quadro (B-29).
  const positionDetails = {
    visible,
    position: [location.longitude, location.latitude] as [number, number],
    bearingDegrees: Math.round(
      getBearingDegrees(scope.latitude, scope.longitude, location.latitude, location.longitude),
    ),
  }
  if (distanceMeters <= radius) {
    return {
      quality: 'trecho',
      distanceMeters,
      segmentIds: segmentId ? [segmentId] : [],
      ceiling: trechoCeiling(point),
      effect: 'eleva',
      validity: 'vigente',
      withinRadius: true,
      ...positionDetails,
    }
  }
  // Fora do raio, só o confirmado visível (trecho no quadro fixo) garante ATENÇÃO; o resto da área
  // avaliada fica na aba técnica.
  return {
    quality: 'trecho',
    distanceMeters,
    segmentIds: segmentId ? [segmentId] : [],
    ceiling: visible ? 1 : 0,
    effect: visible ? 'atencao' : 'tecnica',
    validity: 'vigente',
    withinRadius: false,
    ...positionDetails,
  }
}

/**
 * Regiões (B-45): sem trechos, a ocorrência do CGE no bairro da região é aproximada no mesmo
 * bairro, com a mesma regra da cena (DEC-11 revista: no máximo ATENÇÃO). Devolve só as que casam o
 * bairro; as demais ficam na aba técnica (`pointsInZone`).
 */
export function locateRegionOccurrences(
  points: readonly FloodingPoint[],
  neighborhoods: readonly string[],
): LocatedFloodingPoint[] {
  if (neighborhoods.length === 0) {
    return []
  }
  return points
    .filter((point) => neighborhoodMatches(point.neighborhood, neighborhoods))
    .map((point) => ({
      ...point,
      location: {
        quality: 'aproximada',
        distanceMeters: null,
        segmentIds: [],
        ceiling: 1,
        effect: 'atencao',
        validity: 'vigente',
        ...NO_POSITION,
      },
    }))
}

/**
 * Localiza as ocorrências do dia na cena. Devolve só as que estão na área (trecho ou aproximada);
 * as fora do piloto ficam na aba técnica (`pointsInZone`), como antes.
 */
export function locateLiveOccurrences(
  points: readonly FloodingPoint[],
  scope: SceneOccurrenceScope,
): LocatedFloodingPoint[] {
  const located: LocatedFloodingPoint[] = []
  for (const point of points) {
    const location = locateLiveOccurrence(point, scope)
    if (location.quality !== 'fora_do_piloto') {
      located.push({ ...point, location })
    }
  }
  return located
}
