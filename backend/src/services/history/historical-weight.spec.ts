import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CgeHistoryOccurrence } from '../../repositories/cge-history-repository.js'
import { InMemoryRegionRepository, SAO_PAULO_INITIAL_REGIONS } from '../../repositories/in-memory/in-memory-region-repository.js'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import { createSqliteRepositories, type StorageRepositories } from '../../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import { HistoricalWeightLookup, HistoricalWeightRegionRepository } from './historical-weight-lookup.js'
import {
  computePointWeights,
  computeRegionWeights,
  isChronicSegment,
  weightFromRatio,
} from './historical-weight.js'

function occurrence(date: string, neighborhood: string): CgeHistoryOccurrence {
  return {
    occurrenceKey: `${date}|${neighborhood}`,
    referenceDate: date,
    zone: 'Zona Oeste',
    neighborhood,
    street: 'R X',
    direction: null,
    reference: null,
    timeWindow: null,
    windowStart: null,
    windowEnd: null,
    status: 'inativo-transitavel',
    passable: true,
    fetchedAt: '2026-04-01T12:00:00.000Z',
  }
}

describe('pontos crônicos e peso histórico (B-17)', () => {
  it('marca como crônico o trecho com 3 dias ou mais em 5 anos', () => {
    expect(isChronicSegment(2)).toBe(false)
    expect(isChronicSegment(3)).toBe(true)
  })

  it('nunca fica abaixo da base de 0,75 e satura em 1 (C11)', () => {
    expect(weightFromRatio(0)).toBe(0.75)
    expect(weightFromRatio(0.5)).toBe(0.875)
    expect(weightFromRatio(3)).toBe(1)
    expect(weightFromRatio(-1)).toBe(0.75)
  })

  it('soma os dias-trecho a até 300 m do ponto', () => {
    const asset = readCuratedPointsV2().find((item) => item.id === 'av-do-estado')
    if (!asset) {
      throw new Error('ponto ausente')
    }
    const near = asset.roads.find((road) => road.segmentId && (road.distanceMeters ?? Infinity) <= 300)
    const far = asset.roads.find((road) => road.segmentId && (road.distanceMeters ?? 0) > 1_000)
    const segment = (segmentId: string | undefined, floodDays: number) => ({
      pointId: asset.id,
      segmentId: segmentId ?? '',
      period: '5y' as const,
      floodDays,
      impassableDays: 0,
      cgeDays: floodDays,
      sigrcDays: 0,
      lastDate: '2026-01-27',
    })

    const [weight] = computePointWeights([asset], [segment(near?.segmentId, 5), segment(far?.segmentId, 40)], 'agora')
    expect(weight).toMatchObject({ scope: 'ponto', subjectId: 'av-do-estado', basisDays: 5, weight: 0.875 })
  })

  it('dá o peso das regiões pelos dias com ocorrência no bairro, relativo à maior', () => {
    const weights = computeRegionWeights(
      SAO_PAULO_INITIAL_REGIONS,
      [
        occurrence('2026-01-01', 'Lapa'),
        occurrence('2026-01-02', 'Lapa'),
        occurrence('2026-01-02', 'Lapa'),
        occurrence('2026-01-03', 'Santana'),
      ],
      'agora',
    )
    const byId = new Map(weights.map((entry) => [entry.subjectId, entry]))
    const lapa = SAO_PAULO_INITIAL_REGIONS.find((region) => region.name === 'Lapa')
    const santana = SAO_PAULO_INITIAL_REGIONS.find((region) => region.name.startsWith('Santana'))
    expect(byId.get(lapa?.id ?? '')).toMatchObject({ basisDays: 2, weight: 1 })
    expect(byId.get(santana?.id ?? '')).toMatchObject({ basisDays: 1, weight: 0.875 })
    expect(weights.filter((entry) => entry.basisDays === 0).every((entry) => entry.weight === 0.75)).toBe(true)
  })
})

describe('HistoricalWeightLookup e HistoricalWeightRegionRepository', () => {
  let db: DatabaseSync
  let repos: StorageRepositories

  beforeEach(() => {
    db = openStorageDatabase(':memory:')
    repos = createSqliteRepositories(db)
  })

  afterEach(() => {
    db.close()
  })

  it('aplica o peso calculado às regiões e acha o ponto a até 30 m', async () => {
    const lapa = SAO_PAULO_INITIAL_REGIONS.find((region) => region.name === 'Lapa')
    if (!lapa) {
      throw new Error('região ausente')
    }
    await repos.historicalWeights.replaceAll([
      { scope: 'regiao', subjectId: lapa.id, weight: 0.93, basisDays: 40, latitude: lapa.latitude, longitude: lapa.longitude, computedAt: 'agora' },
      { scope: 'ponto', subjectId: 'p1', weight: 0.98, basisDays: 9, latitude: -23.5686, longitude: -46.607784, computedAt: 'agora' },
    ])
    const lookup = new HistoricalWeightLookup(repos.historicalWeights)
    const regions = new HistoricalWeightRegionRepository(new InMemoryRegionRepository(), lookup)

    expect((await regions.findById(lapa.id))?.historicalRiskWeight).toBe(0.93)
    const others = (await regions.listAll()).filter((region) => region.id !== lapa.id)
    expect(others.every((region) => region.historicalRiskWeight === 0.75)).toBe(true)

    expect(await lookup.pointWeight(-23.5686, -46.6078)).toBe(0.98)
    expect(await lookup.pointWeight(-23.58, -46.6078)).toBeNull()
    // O mesmo casamento de 30 m dá o ponto preparado do by-coordinates (B-45); região não conta.
    expect(await lookup.nearestPreparedPointId(-23.5686, -46.6078)).toBe('p1')
    expect(await lookup.nearestPreparedPointId(-23.58, -46.6078)).toBeNull()
    expect(await lookup.nearestPreparedPointId(lapa.latitude, lapa.longitude)).toBeNull()
  })
})
