import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'

/**
 * A proximidade das ocorrências saiu daqui: na cena, `locateLiveOccurrences` localiza cada uma no
 * trecho (B-18/B-19); nas regiões, `locateRegionOccurrences` casa o bairro da região com a mesma
 * regra da cena (B-45). Fica só o apoio ao texto da peça.
 */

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
