import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import type { SegmentFloodHistory } from '../../repositories/flood-history-repository.js'
import type { HistoricalWeight } from '../../repositories/historical-weight-repository.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { normalizeRegionText, type MonitoringRegion } from '../../repositories/region-repository.js'
import {
  CHRONIC_MIN_FLOOD_DAYS,
  HISTORICAL_WEIGHT_BASE,
  HISTORICAL_WEIGHT_MAX,
  POINT_WEIGHT_RADIUS_METERS,
  POINT_WEIGHT_SATURATION_DAYS,
} from './provisional-history-thresholds.js'

/** Trecho crônico (docs/11 §2.1): recorrência no trecho em 5 anos. */
export function isChronicSegment(floodDays5y: number): boolean {
  return floodDays5y >= CHRONIC_MIN_FLOOD_DAYS
}

function round3(value: number): number {
  return Math.round(value * 1_000) / 1_000
}

/** Peso a partir da base: nunca abaixo dela (C11), satura no máximo. */
export function weightFromRatio(ratio: number): number {
  const bounded = Math.max(0, Math.min(1, ratio))
  return round3(HISTORICAL_WEIGHT_BASE + (HISTORICAL_WEIGHT_MAX - HISTORICAL_WEIGHT_BASE) * bounded)
}

/**
 * Peso histórico de cada ponto preparado (B-17): soma dos dias-trecho em 5 anos nos trechos a até
 * o raio de proximidade, saturando em `POINT_WEIGHT_SATURATION_DAYS`.
 */
export function computePointWeights(
  assets: readonly OohAsset[],
  segments5y: readonly SegmentFloodHistory[],
  computedAt: string,
): HistoricalWeight[] {
  return assets
    .filter((asset) => asset.preparation)
    .map((asset) => {
      const nearSegments = new Set(
        asset.roads
          .filter((road) => road.segmentId && (road.distanceMeters ?? Infinity) <= POINT_WEIGHT_RADIUS_METERS)
          .map((road) => road.segmentId),
      )
      const basisDays = segments5y
        .filter((row) => row.pointId === asset.id && nearSegments.has(row.segmentId))
        .reduce((sum, row) => sum + row.floodDays, 0)
      return {
        scope: 'ponto' as const,
        subjectId: asset.id,
        weight: weightFromRatio(basisDays / POINT_WEIGHT_SATURATION_DAYS),
        basisDays,
        latitude: asset.latitude,
        longitude: asset.longitude,
        computedAt,
      }
    })
}

/** Partes do nome da região comparáveis ao bairro do CGE ("Santana / Tucuruvi" → santana, tucuruvi). */
function regionNameKeys(region: MonitoringRegion): string[] {
  return region.name.split('/').map((part) => normalizeRegionText(part)).filter(Boolean)
}

/**
 * Peso histórico das regiões (B-17): dias com ocorrência do CGE no bairro da região em 5 anos,
 * relativos à região com mais dias. Não depende da localização (o bairro do CGE é a região).
 */
export function computeRegionWeights(
  regions: readonly MonitoringRegion[],
  occurrences5y: readonly CgeHistoryOccurrence[],
  computedAt: string,
): HistoricalWeight[] {
  const daysByNeighborhood = new Map<string, Set<string>>()
  for (const occurrence of occurrences5y) {
    const key = normalizeRegionText(occurrence.neighborhood)
    const days = daysByNeighborhood.get(key) ?? new Set<string>()
    days.add(occurrence.referenceDate)
    daysByNeighborhood.set(key, days)
  }

  const basis = regions.map((region) => {
    const days = new Set<string>()
    for (const key of regionNameKeys(region)) {
      for (const day of daysByNeighborhood.get(key) ?? []) {
        days.add(day)
      }
    }
    return { region, basisDays: days.size }
  })
  const maxDays = Math.max(0, ...basis.map((entry) => entry.basisDays))

  return basis.map(({ region, basisDays }) => ({
    scope: 'regiao' as const,
    subjectId: region.id,
    weight: weightFromRatio(maxDays === 0 ? 0 : basisDays / maxDays),
    basisDays,
    latitude: region.latitude,
    longitude: region.longitude,
    computedAt,
  }))
}
