import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import type { StoredOccurrenceLocation } from '../../repositories/cge-occurrence-location-repository.js'
import {
  HISTORY_PERIOD_DAYS,
  HISTORY_PERIODS,
  type PointHistoryQuality,
  type SegmentFloodHistory,
  type StreetFloodHistory,
} from '../../repositories/flood-history-repository.js'
import type { StoredSigrcOccurrence } from '../../repositories/sigrc-occurrence-repository.js'
import { closestPointOnPolyline, type PlanarXY } from '../../utils/geometry.js'
import { addDaysIso } from '../../utils/temporal.js'
import type { IndexedRoad, PilotRoadIndex } from './locate-cge-occurrence.js'

/**
 * Distância máxima entre a posição (cruzamento do CGE ou ponto SIGRC) e o trecho para contar
 * nele. O SIGRC marca o endereço atendido, às vezes do lado da via.
 */
export const SEGMENT_SNAP_MAX_DISTANCE_METERS = 30

export interface AggregateFloodHistoryInput {
  /** Último dia dos períodos (YYYY-MM-DD). */
  referenceDate: string
  index: PilotRoadIndex
  occurrences: readonly CgeHistoryOccurrence[]
  locations: readonly StoredOccurrenceLocation[]
  sigrc: readonly StoredSigrcOccurrence[]
}

export interface AggregatedFloodHistory {
  segments: SegmentFloodHistory[]
  streets: StreetFloodHistory[]
  quality: PointHistoryQuality[]
}

interface DayMark {
  cge: boolean
  sigrc: boolean
  impassable: boolean
}

/**
 * Trecho mais próximo da posição entre as vias dadas, a até 30 m (snap). Usado pela agregação do
 * histórico e pelas ocorrências ao vivo (B-18), para que as duas caiam no mesmo trecho.
 */
export function nearestSegmentId(roads: readonly IndexedRoad[], position: PlanarXY): string | null {
  let best: { distance: number; segmentId: string } | null = null
  for (const road of roads) {
    if (!road.segmentId) {
      continue
    }
    const closest = closestPointOnPolyline(position, road.planar)
    if (closest && closest.distance <= SEGMENT_SNAP_MAX_DISTANCE_METERS && (!best || closest.distance < best.distance)) {
      best = { distance: closest.distance, segmentId: road.segmentId }
    }
  }
  return best?.segmentId ?? null
}

function markDay(
  store: Map<string, Map<string, Map<string, DayMark>>>,
  pointId: string,
  key: string,
  date: string,
  mark: Partial<DayMark>,
): void {
  const byKey = store.get(pointId) ?? new Map<string, Map<string, DayMark>>()
  store.set(pointId, byKey)
  const byDate = byKey.get(key) ?? new Map<string, DayMark>()
  byKey.set(key, byDate)
  const day = byDate.get(date) ?? { cge: false, sigrc: false, impassable: false }
  byDate.set(date, {
    cge: day.cge || Boolean(mark.cge),
    sigrc: day.sigrc || Boolean(mark.sigrc),
    impassable: day.impassable || Boolean(mark.impassable),
  })
}

function sigrcDate(occurrence: StoredSigrcOccurrence): string | null {
  const date = occurrence.occurrenceDate?.slice(0, 10) ?? null
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

/**
 * Agrega a base histórica por trecho (B-15). A unidade é o **dia com alagamento no trecho**:
 * vários registros no mesmo dia e trecho (sentidos, referências, CGE e SIGRC juntos) contam uma
 * vez. Assim CGE e SIGRC somam sem contar a mesma ocorrência duas vezes (docs/08 §7).
 * - CGE `trecho`: encaixa a posição no trecho mais próximo da **própria via** da ocorrência.
 * - SIGRC: encaixa o ponto em qualquer trecho a até 30 m.
 * - CGE `aproximada`: conta por via do ponto, sem trecho.
 */
export function aggregateFloodHistory(input: AggregateFloodHistoryInput): AggregatedFloodHistory {
  const windowStart = addDaysIso(input.referenceDate, -(HISTORY_PERIOD_DAYS['5y'] - 1))
  const inWindow = (date: string): boolean => date >= windowStart && date <= input.referenceDate

  const segmentDays = new Map<string, Map<string, Map<string, DayMark>>>()
  const streetDays = new Map<string, Map<string, Map<string, DayMark>>>()
  const qualityDates = new Map<string, Array<{ date: string; quality: 'trecho' | 'aproximada' }>>()

  const locationByKey = new Map(input.locations.map((location) => [location.occurrenceKey, location]))
  for (const occurrence of input.occurrences) {
    const location = locationByKey.get(occurrence.occurrenceKey)
    if (!location || location.quality === 'fora_do_piloto' || !inWindow(occurrence.referenceDate)) {
      continue
    }
    for (const pointId of location.pointIds) {
      const point = input.index.findPoint(pointId)
      if (!point) {
        continue
      }
      const pointQuality = qualityDates.get(pointId) ?? []
      qualityDates.set(pointId, pointQuality)
      pointQuality.push({ date: occurrence.referenceDate, quality: location.quality })

      if (location.quality === 'aproximada' || location.latitude === null || location.longitude === null) {
        markDay(streetDays, pointId, occurrence.street.trim().toUpperCase(), occurrence.referenceDate, {
          cge: true,
          impassable: !occurrence.passable,
        })
        continue
      }
      const position = point.projection.toPlanar([location.longitude, location.latitude])
      const segmentId = nearestSegmentId(input.index.matchRoads(point, occurrence.street), position)
      if (segmentId) {
        markDay(segmentDays, pointId, segmentId, occurrence.referenceDate, {
          cge: true,
          impassable: !occurrence.passable,
        })
      }
    }
  }

  for (const occurrence of input.sigrc) {
    const date = sigrcDate(occurrence)
    if (!date || !inWindow(date) || occurrence.latitude === null || occurrence.longitude === null) {
      continue
    }
    for (const point of input.index.allPoints()) {
      const position = point.projection.toPlanar([occurrence.longitude, occurrence.latitude])
      const segmentId = nearestSegmentId(point.roads, position)
      if (segmentId) {
        markDay(segmentDays, point.id, segmentId, date, { sigrc: true })
      }
    }
  }

  const segments: SegmentFloodHistory[] = []
  const streets: StreetFloodHistory[] = []
  const quality: PointHistoryQuality[] = []

  for (const period of HISTORY_PERIODS) {
    const from = addDaysIso(input.referenceDate, -(HISTORY_PERIOD_DAYS[period] - 1))
    const datesInPeriod = (byDate: Map<string, DayMark>): Array<[string, DayMark]> =>
      [...byDate.entries()].filter(([date]) => date >= from && date <= input.referenceDate)

    for (const [pointId, bySegment] of segmentDays) {
      for (const [segmentId, byDate] of bySegment) {
        const days = datesInPeriod(byDate)
        if (days.length === 0) {
          continue
        }
        segments.push({
          pointId,
          segmentId,
          period,
          floodDays: days.length,
          impassableDays: days.filter(([, mark]) => mark.impassable).length,
          cgeDays: days.filter(([, mark]) => mark.cge).length,
          sigrcDays: days.filter(([, mark]) => mark.sigrc).length,
          lastDate: days.map(([date]) => date).sort().at(-1) ?? from,
        })
      }
    }

    for (const [pointId, byStreet] of streetDays) {
      for (const [street, byDate] of byStreet) {
        const days = datesInPeriod(byDate)
        if (days.length === 0) {
          continue
        }
        streets.push({
          pointId,
          street,
          period,
          floodDays: days.length,
          impassableDays: days.filter(([, mark]) => mark.impassable).length,
          lastDate: days.map(([date]) => date).sort().at(-1) ?? from,
        })
      }
    }

    for (const [pointId, entries] of qualityDates) {
      const inPeriod = entries.filter((entry) => entry.date >= from && entry.date <= input.referenceDate)
      quality.push({
        pointId,
        period,
        trecho: inPeriod.filter((entry) => entry.quality === 'trecho').length,
        aproximada: inPeriod.filter((entry) => entry.quality === 'aproximada').length,
      })
    }
  }

  return { segments, streets, quality }
}
