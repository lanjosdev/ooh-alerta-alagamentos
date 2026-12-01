import type { CuratedRoadSegment } from '../../repositories/ooh-asset-repository.js'
import { collectSceneStreetNames } from '../../utils/street-name.js'
import { PROVISIONAL_PROXIMITY_RADIUS_METERS } from '../evidence/provisional-evidence-thresholds.js'

export interface ProximitySource {
  roads: ReadonlyArray<Pick<CuratedRoadSegment, 'streetName' | 'role' | 'distanceMeters'>>
  aliases?: readonly string[]
}

/**
 * `true` se o trecho entra na proximidade do ponto: é do corredor alvo ou está a até o raio.
 * Dados sem preparação (revisão 1 dos curados, sem `role`) contam inteiros, como antes.
 */
export function isProximitySegment(
  road: Pick<CuratedRoadSegment, 'role' | 'distanceMeters'>,
  radiusMeters: number = PROVISIONAL_PROXIMITY_RADIUS_METERS,
): boolean {
  if (road.role === undefined) {
    return true
  }
  return road.role === 'alvo' || (road.distanceMeters ?? Number.POSITIVE_INFINITY) <= radiusMeters
}

/**
 * Nomes de via que tornam uma ocorrência do CGE "próxima" do ponto (etapa 2): corredor alvo, vias
 * com algum trecho a até o raio de proximidade e apelidos do ponto, expandidos pela tabela global.
 * É a mesma lista usada pelo motor e pelo Y das métricas dos cenários (docs/11 §8.1).
 */
export function collectProximityStreetNames(
  source: ProximitySource,
  radiusMeters: number = PROVISIONAL_PROXIMITY_RADIUS_METERS,
): string[] {
  return collectSceneStreetNames({
    roads: source.roads.filter((road) => isProximitySegment(road, radiusMeters)),
    aliases: source.aliases,
  })
}

/**
 * `true` se o trecho está a até o raio do ponto, **seja alvo ou vizinho**. É o que acende a mancha
 * de água de uma ocorrência casada pelo nome: sem a posição da ocorrência (B-14), pintar a via alvo
 * inteira (até a borda do quadro) faria pontos vizinhos mostrarem manchas diferentes para a mesma
 * ocorrência e pintaria a via toda (D11). Dados sem preparação (sem distância) contam inteiros.
 */
export function isWithinProximityRadius(
  road: Pick<CuratedRoadSegment, 'distanceMeters'>,
  radiusMeters: number = PROVISIONAL_PROXIMITY_RADIUS_METERS,
): boolean {
  return road.distanceMeters === undefined || road.distanceMeters <= radiusMeters
}
