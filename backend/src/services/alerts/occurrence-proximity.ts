import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { normalizeRegionText } from '../../repositories/region-repository.js'
import { normalizeStreetName, streetsMatch } from '../../utils/street-name.js'

/**
 * Contexto para decidir se uma ocorrência do CGE está "próxima" do local avaliado.
 * - `streetNames`: vias da cena (alvo e vizinhas, curadas ou OSM) e apelidos do ponto, já
 *   normalizadas por `collectSceneStreetNames`.
 * - `neighborhoods`: bairros do local (feeds de região, que não têm vias).
 */
export interface OccurrenceProximityContext {
  zone: string | null
  streetNames?: readonly string[]
  neighborhoods?: readonly string[]
}

function splitNeighborhoods(values: readonly string[]): string[] {
  return values
    .flatMap((value) => value.split('/'))
    .map((value) => normalizeRegionText(value))
    .filter((value) => value.length > 0)
}

/**
 * Proximidade provisória da etapa 1 (até a vizinhança por distância do B-19): uma ocorrência do
 * CGE é próxima quando está **na mesma zona** do local e
 * - a via casa com uma via da cena ou um apelido (localização aproximada pelo nome da via); ou
 * - o bairro do CGE casa com um bairro do local (feeds de região).
 *
 * As demais ocorrências da zona não elevam a cena: ficam só na aba técnica (`pointsInZone`).
 * Sem vias nem bairros (ex.: `/v1/alerts/by-coordinates`), nenhuma ocorrência é próxima.
 */
export function selectNearbyOccurrences(
  points: readonly FloodingPoint[],
  context: OccurrenceProximityContext,
): FloodingPoint[] {
  if (!context.zone) {
    return []
  }
  const zone = normalizeRegionText(context.zone)
  const streetNames = (context.streetNames ?? []).filter((name) => name.length > 0)
  const neighborhoods = splitNeighborhoods(context.neighborhoods ?? [])
  if (streetNames.length === 0 && neighborhoods.length === 0) {
    return []
  }

  return points.filter((point) => {
    if (normalizeRegionText(point.zone) !== zone) {
      return false
    }
    const street = normalizeStreetName(point.street)
    if (streetNames.some((name) => streetsMatch(name, street))) {
      return true
    }
    const pointNeighborhoods = splitNeighborhoods([point.neighborhood])
    return pointNeighborhoods.some((name) => neighborhoods.includes(name))
  })
}

/** Vias das ocorrências ativas, sem repetir, priorizando as intransitáveis (texto da peça). */
export function listActiveStreets(points: readonly FloodingPoint[], limit: number = 2): string[] {
  const prioritized = [...points]
    .filter((point) => point.active)
    .sort((a, b) => Number(a.passable) - Number(b.passable))

  const uniqueStreets: string[] = []
  for (const point of prioritized) {
    if (!uniqueStreets.includes(point.street)) {
      uniqueStreets.push(point.street)
    }
    if (uniqueStreets.length >= limit) {
      break
    }
  }
  return uniqueStreets
}
