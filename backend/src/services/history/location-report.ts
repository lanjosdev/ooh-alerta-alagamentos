import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import type { StoredOccurrenceLocation } from '../../repositories/cge-occurrence-location-repository.js'
import type { OccurrenceLocationQuality, OccurrenceLocationReason } from './locate-cge-occurrence.js'

/** Contagem por qualidade e taxa de não localizadas (aproximadas ÷ (trecho + aproximadas)). */
export interface LocationQualityCount {
  trecho: number
  aproximada: number
  /** `null` quando não há ocorrência na área. */
  notLocatedRate: number | null
}

export interface UnresolvedPair {
  street: string
  reference: string | null
  count: number
  reason: OccurrenceLocationReason | null
  pointIds: string[]
}

/** Relatório de qualidade da localização (métrica do B-14, docs/08 §4.1). */
export interface LocationReport {
  occurrences: number
  byQuality: Record<OccurrenceLocationQuality, number>
  pilot: LocationQualityCount
  byPoint: Array<{ pointId: string } & LocationQualityCount>
  byNeighborhood: Array<{ neighborhood: string } & LocationQualityCount>
  /** Pares via + referência aproximados que se repetem: candidatos à tabela curada. */
  recurringUnresolved: UnresolvedPair[]
}

function qualityCount(trecho: number, aproximada: number): LocationQualityCount {
  const total = trecho + aproximada
  return {
    trecho,
    aproximada,
    notLocatedRate: total === 0 ? null : Math.round((aproximada / total) * 1_000) / 1_000,
  }
}

interface LocatedOccurrence {
  occurrence: CgeHistoryOccurrence
  location: StoredOccurrenceLocation
}

function countBy(
  items: readonly LocatedOccurrence[],
  keyOf: (item: LocatedOccurrence) => string[],
): Map<string, { trecho: number; aproximada: number }> {
  const counts = new Map<string, { trecho: number; aproximada: number }>()
  for (const item of items) {
    for (const key of keyOf(item)) {
      const entry = counts.get(key) ?? { trecho: 0, aproximada: 0 }
      counts.set(key, entry)
      if (item.location.quality === 'trecho') {
        entry.trecho += 1
      } else {
        entry.aproximada += 1
      }
    }
  }
  return counts
}

export function buildLocationReport(
  occurrences: readonly CgeHistoryOccurrence[],
  locations: readonly StoredOccurrenceLocation[],
  options: { minRecurrence?: number } = {},
): LocationReport {
  const byKey = new Map(locations.map((location) => [location.occurrenceKey, location]))
  const joined = occurrences.flatMap((occurrence): LocatedOccurrence[] => {
    const location = byKey.get(occurrence.occurrenceKey)
    return location ? [{ occurrence, location }] : []
  })

  const byQuality: Record<OccurrenceLocationQuality, number> = { trecho: 0, aproximada: 0, fora_do_piloto: 0 }
  for (const { location } of joined) {
    byQuality[location.quality] += 1
  }

  const inPilot = joined.filter(({ location }) => location.quality !== 'fora_do_piloto')
  const byPoint = countBy(inPilot, ({ location }) => location.pointIds)
  const byNeighborhood = countBy(inPilot, ({ occurrence }) => [occurrence.neighborhood])

  const unresolved = new Map<string, UnresolvedPair>()
  for (const { occurrence, location } of inPilot) {
    if (location.quality !== 'aproximada') {
      continue
    }
    const key = `${occurrence.street}|${occurrence.reference ?? ''}`
    const pair = unresolved.get(key) ?? {
      street: occurrence.street,
      reference: occurrence.reference,
      count: 0,
      reason: location.reason,
      pointIds: location.pointIds,
    }
    pair.count += 1
    unresolved.set(key, pair)
  }
  const minRecurrence = options.minRecurrence ?? 2

  return {
    occurrences: joined.length,
    byQuality,
    pilot: qualityCount(byQuality.trecho, byQuality.aproximada),
    byPoint: [...byPoint.entries()]
      .map(([pointId, count]) => ({ pointId, ...qualityCount(count.trecho, count.aproximada) }))
      .sort((a, b) => a.pointId.localeCompare(b.pointId)),
    byNeighborhood: [...byNeighborhood.entries()]
      .map(([neighborhood, count]) => ({ neighborhood, ...qualityCount(count.trecho, count.aproximada) }))
      .sort((a, b) => b.trecho + b.aproximada - (a.trecho + a.aproximada)),
    recurringUnresolved: [...unresolved.values()]
      .filter((pair) => pair.count >= minRecurrence)
      .sort((a, b) => b.count - a.count || a.street.localeCompare(b.street)),
  }
}
