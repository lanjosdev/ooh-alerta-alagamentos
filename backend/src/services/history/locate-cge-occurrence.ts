import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import {
  closestApproachBetweenPolylines,
  polylineLengthMeters,
  type PlanarXY,
} from '../../utils/geometry.js'
import { createLocalProjection, type LocalProjection } from '../../utils/spatial-grid.js'
import {
  anyVariantMatches,
  streetNameVariants,
  type ParsedStreetName,
} from '../../utils/street-match.js'
import { classifyCgeReference } from './cge-reference.js'
import {
  buildCuratedLocationIndex,
  findCuratedLocation,
  type CuratedOccurrenceLocation,
} from './curated-occurrence-locations.js'

/**
 * Versão do método de localização (DEC-19). Mudar a regra, os limiares ou a tabela curada exige
 * subir a versão: a localização de todo o histórico é refeita.
 */
export const LOCATOR_VERSION = 3
/**
 * Distância máxima entre a via e a referência para valer como cruzamento. Calibrada com os 5 anos
 * do CGE (02/12/2026): de 40 a 100 m aparecem cruzamentos reais de avenidas largas e nós
 * deslocados no OSM (ex.: Av. Mercúrio × R. da Cantareira a 95 m).
 */
export const CROSSING_MAX_DISTANCE_METERS = 100
/**
 * Acima disto, a referência está na área mas o cruzamento não (ex.: Av. Paulista × R. da
 * Consolação a 932 m, vista do ponto da 23 de Maio): a ocorrência é fora do piloto. Entre os dois
 * limites, fica aproximada.
 */
export const CROSSING_OUTSIDE_AREA_METERS = 150
/** Túnel mais longo que isto não é localizado pelo "meio do mesmo". */
export const TUNNEL_MAX_LENGTH_METERS = 1_500

/**
 * Qualidade da localização (docs/11 §2.3, `location`):
 * - `trecho`: posição no trecho de uma das áreas avaliadas;
 * - `aproximada`: via dentro da área de um ponto, posição não resolvida (só via e bairro);
 * - `fora_do_piloto`: via fora de todas as áreas, ou referência que não está na área (a
 *   ocorrência é em outra parte da mesma via).
 */
export type OccurrenceLocationQuality = 'trecho' | 'aproximada' | 'fora_do_piloto'
export type OccurrenceLocationMethod = 'cruzamento' | 'meio-tunel' | 'tabela-curada'
export type OccurrenceLocationReason =
  | 'via-fora-das-areas'
  | 'referencia-fora-da-area'
  | 'cruzamento-fora-da-area'
  | 'referencia-sem-cruzamento'
  | 'referencia-numero'
  | 'referencia-texto'
  | 'referencia-vazia'
  | 'tunel-longo'

export interface OccurrenceToLocate {
  zone: string
  street: string
  reference: string | null
}

export interface OccurrenceLocation {
  quality: OccurrenceLocationQuality
  method: OccurrenceLocationMethod | null
  latitude: number | null
  longitude: number | null
  /** Pontos cuja área contém a ocorrência (trecho) ou a via dela (aproximada). */
  pointIds: string[]
  /** Motivo de não estar no trecho (ou `null` quando está). */
  reason: OccurrenceLocationReason | null
}

/** Trecho de um ponto preparado no plano local do ponto. */
export interface IndexedRoad {
  osmId: string
  segmentId: string | null
  pieceIndex: number
  planar: PlanarXY[]
}

interface IndexedStreet {
  variants: ParsedStreetName[]
  roads: IndexedRoad[]
}

/** Ponto preparado indexado: zona, projeção local e trechos agrupados por nome de via. */
export interface IndexedPoint {
  id: string
  zoneKey: string
  projection: LocalProjection
  streets: IndexedStreet[]
  roads: IndexedRoad[]
  matchCache: Map<string, IndexedRoad[]>
}

export function normalizeZoneKey(zone: string): string {
  return zone
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function pieceIndexOf(segmentId: string | undefined): number {
  const index = Number(segmentId?.split(':').pop())
  return Number.isFinite(index) ? index : 0
}

/**
 * Índice das vias guardadas nos pontos preparados (B-32), que formam as áreas do piloto.
 * Pontos sem preparação (sem `segmentId`) ficam de fora. Não consulta a rede.
 */
export class PilotRoadIndex {
  private readonly points: IndexedPoint[]

  constructor(assets: readonly OohAsset[]) {
    this.points = assets
      .filter((asset) => asset.preparation && asset.roads.some((road) => road.segmentId))
      .map((asset) => {
        const projection = createLocalProjection(asset.latitude)
        const byName = new Map<string, IndexedStreet>()
        const roads: IndexedRoad[] = []
        for (const road of asset.roads) {
          let street = byName.get(road.streetName)
          if (!street) {
            street = { variants: streetNameVariants(road.streetName), roads: [] }
            byName.set(road.streetName, street)
          }
          const indexed: IndexedRoad = {
            osmId: road.osmId,
            segmentId: road.segmentId ?? null,
            pieceIndex: pieceIndexOf(road.segmentId),
            planar: road.coordinates.map((coordinate) => projection.toPlanar(coordinate)),
          }
          street.roads.push(indexed)
          roads.push(indexed)
        }
        return {
          id: asset.id,
          zoneKey: normalizeZoneKey(asset.zone),
          projection,
          streets: [...byName.values()],
          roads,
          matchCache: new Map<string, IndexedRoad[]>(),
        }
      })
  }

  get pointIds(): string[] {
    return this.points.map((point) => point.id)
  }

  allPoints(): readonly IndexedPoint[] {
    return this.points
  }

  findPoint(pointId: string): IndexedPoint | null {
    return this.points.find((point) => point.id === pointId) ?? null
  }

  /** Trechos do ponto cuja via casa com o nome (casamento tolerante, com cache por nome). */
  matchRoads(point: IndexedPoint, rawName: string): IndexedRoad[] {
    const cached = point.matchCache.get(rawName)
    if (cached) {
      return cached
    }
    const variants = streetNameVariants(rawName)
    const roads = point.streets
      .filter((street) => anyVariantMatches(street.variants, variants))
      .flatMap((street) => street.roads)
    point.matchCache.set(rawName, roads)
    return roads
  }
}

type PointResult =
  | { kind: 'trecho'; method: OccurrenceLocationMethod; position: PlanarXY }
  | { kind: 'aproximada'; reason: OccurrenceLocationReason }
  | { kind: 'fora'; reason: OccurrenceLocationReason }

function locateCrossing(
  index: PilotRoadIndex,
  point: IndexedPoint,
  streetRoads: IndexedRoad[],
  referenceName: string,
  method: OccurrenceLocationMethod,
): PointResult {
  const streetSet = new Set(streetRoads)
  const referenceRoads = index.matchRoads(point, referenceName).filter((road) => !streetSet.has(road))
  if (referenceRoads.length === 0) {
    return { kind: 'fora', reason: 'referencia-fora-da-area' }
  }
  let best: { distance: number; point: PlanarXY } | null = null
  for (const street of streetRoads) {
    for (const reference of referenceRoads) {
      const approach = closestApproachBetweenPolylines(street.planar, reference.planar)
      if (approach && (!best || approach.distance < best.distance)) {
        best = approach
      }
      if (best?.distance === 0) {
        break
      }
    }
  }
  if (!best || best.distance > CROSSING_OUTSIDE_AREA_METERS) {
    return { kind: 'fora', reason: 'cruzamento-fora-da-area' }
  }
  if (best.distance > CROSSING_MAX_DISTANCE_METERS) {
    return { kind: 'aproximada', reason: 'referencia-sem-cruzamento' }
  }
  return { kind: 'trecho', method, position: best.point }
}

/** Meio do túnel: ponto médio da via mais longa que casa com o nome, se o túnel for curto. */
function locateTunnelMiddle(streetRoads: IndexedRoad[]): PointResult {
  const byWay = new Map<string, IndexedRoad[]>()
  for (const road of streetRoads) {
    byWay.set(road.osmId, [...(byWay.get(road.osmId) ?? []), road])
  }
  let longest: PlanarXY[] = []
  let longestLength = 0
  for (const pieces of byWay.values()) {
    const line = [...pieces]
      .sort((a, b) => a.pieceIndex - b.pieceIndex)
      .flatMap((piece, order) => (order === 0 ? piece.planar : piece.planar.slice(1)))
    const length = polylineLengthMeters(line)
    if (length > longestLength) {
      longest = line
      longestLength = length
    }
  }
  if (longestLength === 0 || longestLength > TUNNEL_MAX_LENGTH_METERS) {
    return { kind: 'aproximada', reason: 'tunel-longo' }
  }
  const half = longestLength / 2
  let walked = 0
  for (let i = 1; i < longest.length; i += 1) {
    const a = longest[i - 1]
    const b = longest[i]
    if (!a || !b) {
      continue
    }
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (walked + length >= half && length > 0) {
      const t = (half - walked) / length
      return {
        kind: 'trecho',
        method: 'meio-tunel',
        position: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) },
      }
    }
    walked += length
  }
  return { kind: 'aproximada', reason: 'tunel-longo' }
}

function locateInPoint(
  occurrence: OccurrenceToLocate,
  index: PilotRoadIndex,
  point: IndexedPoint,
  streetRoads: IndexedRoad[],
  curated: CuratedOccurrenceLocation | null,
): PointResult {
  if (curated?.resolution.kind === 'referencia') {
    return locateCrossing(index, point, streetRoads, curated.resolution.referenceStreet, 'tabela-curada')
  }
  const kind = classifyCgeReference(occurrence.reference)
  switch (kind) {
    case 'via':
      return locateCrossing(index, point, streetRoads, occurrence.reference ?? '', 'cruzamento')
    case 'meio':
      return locateTunnelMiddle(streetRoads)
    case 'numero':
      return { kind: 'aproximada', reason: 'referencia-numero' }
    case 'texto':
      return { kind: 'aproximada', reason: 'referencia-texto' }
    case 'vazia':
      return { kind: 'aproximada', reason: 'referencia-vazia' }
  }
}

/** Motivo do primeiro ponto que viu a via mas não a posição (referência ou cruzamento fora). */
function foraReason(results: ReadonlyArray<{ result: PointResult }>): OccurrenceLocationReason {
  for (const { result } of results) {
    if (result.kind === 'fora') {
      return result.reason
    }
  }
  return 'via-fora-das-areas'
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

const DEFAULT_CURATED_INDEX = buildCuratedLocationIndex()

/**
 * Localiza uma ocorrência do CGE nas áreas dos pontos preparados (DEC-19), sem rede:
 * 1. a via da ocorrência casa (tolerante) com vias da área de cada ponto da mesma zona do CGE;
 *    em ponto de outra zona, só vale o cruzamento resolvido na geometria (v3);
 * 2. a referência vira posição pelo cruzamento com a via de referência (≤ 100 m), pelo meio do
 *    túnel ou pela tabela curada; número e texto livre ficam `aproximada`;
 * 3. referência que não está na área significa outra parte da mesma via (`fora_do_piloto`).
 */
export function locateCgeOccurrence(
  occurrence: OccurrenceToLocate,
  index: PilotRoadIndex,
  curatedIndex: ReadonlyMap<string, CuratedOccurrenceLocation> = DEFAULT_CURATED_INDEX,
): OccurrenceLocation {
  const curated = findCuratedLocation(curatedIndex, occurrence.street, occurrence.reference)
  const results: Array<{ point: IndexedPoint; result: PointResult }> = []
  const zoneKey = normalizeZoneKey(occurrence.zone)

  for (const point of index.allPoints()) {
    const streetRoads = index.matchRoads(point, occurrence.street)
    if (streetRoads.length === 0) {
      continue
    }
    if (point.zoneKey !== zoneKey) {
      // Fora da zona do CGE, só vale o cruzamento resolvido na geometria (v3): a zona atribuída pelo
      // CGE ao mesmo cruzamento mudou com o tempo (ex.: Batista Pereira × Av. do Estado em
      // Centro/Sé até 2023 e em Zona Sudeste/Ipiranga depois). Sem cruzamento, a zona decide.
      const resolvesByCrossing = curated
        ? curated.resolution.kind === 'referencia'
        : classifyCgeReference(occurrence.reference) === 'via'
      if (!resolvesByCrossing) {
        continue
      }
      const result = locateInPoint(occurrence, index, point, streetRoads, curated)
      if (result.kind === 'trecho') {
        results.push({ point, result })
      }
      continue
    }
    if (curated?.resolution.kind === 'coordenada') {
      results.push({
        point,
        result: {
          kind: 'trecho',
          method: 'tabela-curada',
          position: point.projection.toPlanar([curated.resolution.longitude, curated.resolution.latitude]),
        },
      })
      continue
    }
    results.push({ point, result: locateInPoint(occurrence, index, point, streetRoads, curated) })
  }

  const located = results.find((entry) => entry.result.kind === 'trecho')
  if (located && located.result.kind === 'trecho') {
    const [longitude, latitude] = located.point.projection.toLonLat(located.result.position)
    return {
      quality: 'trecho',
      method: located.result.method,
      latitude: roundCoordinate(latitude),
      longitude: roundCoordinate(longitude),
      pointIds: results.filter((entry) => entry.result.kind !== 'fora').map((entry) => entry.point.id),
      reason: null,
    }
  }

  const approximate = results.filter((entry) => entry.result.kind === 'aproximada')
  const firstApproximate = approximate[0]?.result
  if (firstApproximate && firstApproximate.kind === 'aproximada') {
    return {
      quality: 'aproximada',
      method: null,
      latitude: null,
      longitude: null,
      pointIds: approximate.map((entry) => entry.point.id),
      reason: firstApproximate.reason,
    }
  }

  return {
    quality: 'fora_do_piloto',
    method: null,
    latitude: null,
    longitude: null,
    pointIds: [],
    reason: results.length > 0 ? foraReason(results) : 'via-fora-das-areas',
  }
}
