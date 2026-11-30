import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import type { CgeFloodingObservation } from '../cge-flooding-snapshot-repository.js'
import type { SigrcOccurrence } from '../sigrc-occurrence-repository.js'
import { createSqliteRepositories, type StorageRepositories } from './sqlite-repositories.js'

let db: DatabaseSync
let repos: StorageRepositories

beforeEach(() => {
  db = openStorageDatabase(':memory:')
  repos = createSqliteRepositories(db)
})

afterEach(() => {
  db.close()
})

function buildSigrc(id: string, overrides: Partial<SigrcOccurrence> = {}): SigrcOccurrence {
  return {
    layer: 'risco_ocorrencia_alagamento',
    id,
    occurrenceDate: '2026-04-01Z',
    occurrenceType: 'ALAGAMENTO',
    subprefecture: 'VP - VILA PRUDENTE',
    district: null,
    loadDate: '2026-11-16Z',
    sourceSystem: 'SIGRC',
    longitude: -46.58,
    latitude: -23.58,
    properties: { cd_identificador: id },
    ...overrides,
  }
}

function buildObservation(overrides: Partial<CgeFloodingObservation> = {}): CgeFloodingObservation {
  return {
    occurrenceKey: '2026-12-01|zona sul|moema|av. ibirapuera|bairro/centro|ref|14:30',
    windowStart: '14:30',
    windowEnd: null,
    zone: 'Zona Sul',
    neighborhood: 'Moema',
    street: 'Av. Ibirapuera',
    direction: 'Bairro/Centro',
    reference: 'Ref',
    timeWindow: 'Desde 14:30',
    status: 'ativo-transitavel',
    active: true,
    passable: true,
    ...overrides,
  }
}

describe('SqliteCollectorRunRepository', () => {
  it('registra execuções e aponta lacunas sem coleta', async () => {
    const base = Date.parse('2026-12-01T12:00:00.000Z')
    const at = (minutes: number): string => new Date(base + minutes * 60_000).toISOString()

    for (const minute of [0, 5, 10, 60, 65]) {
      await repos.collectorRuns.record({
        source: 'cge-floodings',
        startedAt: at(minute),
        finishedAt: at(minute),
        status: 'ok',
        itemsCount: 1,
        message: null,
      })
    }
    await repos.collectorRuns.record({
      source: 'cge-floodings',
      startedAt: at(70),
      finishedAt: at(70),
      status: 'error',
      itemsCount: null,
      message: 'timeout',
    })

    expect(await repos.collectorRuns.listBySource('cge-floodings')).toHaveLength(6)
    const gaps = await repos.collectorRuns.findGaps('cge-floodings', 15, { until: at(100) })
    expect(gaps).toEqual([
      { source: 'cge-floodings', fromAt: at(10), toAt: at(60), gapMinutes: 50 },
      { source: 'cge-floodings', fromAt: at(65), toAt: at(100), gapMinutes: 35 },
    ])
  })
})

describe('SqliteSigrcOccurrenceRepository', () => {
  it('acumula ocorrências sem duplicar por camada e cd_identificador', async () => {
    const first = await repos.sigrcOccurrences.saveSnapshot({
      layer: 'risco_ocorrencia_alagamento',
      fetchedAt: '2026-12-01T10:00:00.000Z',
      numberMatched: 2,
      occurrences: [buildSigrc('1'), buildSigrc('2')],
    })
    const second = await repos.sigrcOccurrences.saveSnapshot({
      layer: 'risco_ocorrencia_alagamento',
      fetchedAt: '2026-12-01T16:00:00.000Z',
      numberMatched: 2,
      occurrences: [buildSigrc('2'), buildSigrc('3')],
    })
    await repos.sigrcOccurrences.saveSnapshot({
      layer: 'risco_ocorrencia_inundacao',
      fetchedAt: '2026-12-01T16:00:00.000Z',
      numberMatched: 1,
      occurrences: [buildSigrc('1', { layer: 'risco_ocorrencia_inundacao' })],
    })

    expect(first.newCount).toBe(2)
    expect(second.newCount).toBe(1)
    expect(first.contentHash).not.toBe(second.contentHash)

    const alagamentos = await repos.sigrcOccurrences.listOccurrences({
      layer: 'risco_ocorrencia_alagamento',
    })
    expect(alagamentos.map((item) => item.id)).toEqual(['1', '2', '3'])
    const persisted = alagamentos.find((item) => item.id === '2')
    expect(persisted?.firstSeenAt).toBe('2026-12-01T10:00:00.000Z')
    expect(persisted?.lastSeenAt).toBe('2026-12-01T16:00:00.000Z')
    expect(persisted?.properties).toEqual({ cd_identificador: '2' })
    // Dado que sumiu da camada continua guardado (a camada só mantém o ano corrente).
    expect(alagamentos.find((item) => item.id === '1')?.lastSeenAt).toBe('2026-12-01T10:00:00.000Z')

    expect(await repos.sigrcOccurrences.listOccurrences()).toHaveLength(4)
    expect(await repos.sigrcOccurrences.listSnapshots({ layer: 'risco_ocorrencia_alagamento' })).toHaveLength(2)
  })
})

describe('SqliteCgeFloodingSnapshotRepository', () => {
  it('guarda o HTML só quando os pontos mudam e acompanha cada ocorrência', async () => {
    const first = await repos.cgeFloodingSnapshots.saveSnapshot({
      fetchedAt: '2026-12-01T17:40:00.000Z',
      referenceDate: '2026-12-01',
      rawHtml: '<html>1</html>',
      observations: [buildObservation()],
    })
    const unchanged = await repos.cgeFloodingSnapshots.saveSnapshot({
      fetchedAt: '2026-12-01T17:45:00.000Z',
      referenceDate: '2026-12-01',
      rawHtml: '<html>1 com rodapé diferente</html>',
      observations: [buildObservation()],
    })
    const closed = await repos.cgeFloodingSnapshots.saveSnapshot({
      fetchedAt: '2026-12-01T18:30:00.000Z',
      referenceDate: '2026-12-01',
      rawHtml: '<html>2</html>',
      observations: [
        buildObservation({
          timeWindow: 'De 14:30 a 15:10',
          windowEnd: '15:10',
          status: 'inativo-transitavel',
          active: false,
        }),
      ],
    })

    expect(first).toMatchObject({ changed: true, newOccurrences: 1, activeCount: 1 })
    expect(unchanged).toMatchObject({ changed: false, newOccurrences: 0, statusChanges: 0 })
    expect(closed).toMatchObject({ changed: true, statusChanges: 1, activeCount: 0 })

    expect(await repos.cgeFloodingSnapshots.getRawHtml(first.snapshotId)).toBe('<html>1</html>')
    expect(await repos.cgeFloodingSnapshots.getRawHtml(unchanged.snapshotId)).toBeNull()

    const [tracked] = await repos.cgeFloodingSnapshots.listTrackedOccurrences({
      referenceDateFrom: '2026-12-01',
    })
    expect(tracked).toMatchObject({
      windowStart: '14:30',
      windowEnd: '15:10',
      statusFirst: 'ativo-transitavel',
      statusLast: 'inativo-transitavel',
      firstSeenAt: '2026-12-01T17:40:00.000Z',
      lastSeenAt: '2026-12-01T18:30:00.000Z',
      firstInactiveAt: '2026-12-01T18:30:00.000Z',
      timeWindowFirst: 'Desde 14:30',
      timeWindowLast: 'De 14:30 a 15:10',
    })

    const changes = await repos.cgeFloodingSnapshots.listStatusChanges(tracked.occurrenceKey)
    expect(changes.map((change) => change.status)).toEqual(['ativo-transitavel', 'inativo-transitavel'])
    expect(await repos.cgeFloodingSnapshots.listSnapshots()).toHaveLength(3)
  })
})

describe('SqliteStationReadingRepository', () => {
  it('guarda e filtra leituras por estação e período', async () => {
    await repos.stationReadings.saveReadings([
      {
        stationId: '503',
        fetchedAt: '2026-12-01T12:00:00.000Z',
        status: 'ok',
        currentPeriodMm: 1.2,
        previousPeriodMm: 0,
        resetTime: '07:00',
        temperatureC: 24.1,
        humidityPercent: 80,
        rawHtml: null,
        errorMessage: null,
      },
      {
        stationId: '1000635',
        fetchedAt: '2026-12-01T12:00:00.000Z',
        status: 'sem-chuva',
        currentPeriodMm: null,
        previousPeriodMm: null,
        resetTime: null,
        temperatureC: 19.1,
        humidityPercent: 98.9,
        rawHtml: null,
        errorMessage: null,
      },
    ])

    const readings = await repos.stationReadings.listReadings({ stationId: '503' })
    expect(readings).toHaveLength(1)
    expect(readings[0]).toMatchObject({ currentPeriodMm: 1.2, status: 'ok' })
    expect(await repos.stationReadings.listReadings({ since: '2026-12-02T00:00:00.000Z' })).toHaveLength(0)
  })
})

describe('SqliteInmetAlertSnapshotRepository', () => {
  it('faz upsert por id e filtra pela vigência', async () => {
    const alert: OfficialWeatherAlert = {
      id: '123',
      code: '123',
      title: 'Tempestade',
      severity: 'Perigo Potencial',
      severityRank: 1,
      colorHex: '#FFFE00',
      startsAt: '2026-12-01T12:00:00-03:00',
      endsAt: '2026-12-02T12:00:00-03:00',
      risks: ['Chuva forte'],
      instructions: [],
      matchedBy: ['ibge'],
    }

    expect(await repos.inmetAlerts.upsertAlerts('2026-12-01T15:00:00.000Z', [alert])).toEqual({
      newCount: 1,
      seenCount: 1,
    })
    expect(await repos.inmetAlerts.upsertAlerts('2026-12-01T15:15:00.000Z', [alert])).toEqual({
      newCount: 0,
      seenCount: 1,
    })

    const [stored] = await repos.inmetAlerts.listAlerts({ activeFrom: '2026-12-01T13:00:00-03:00' })
    expect(stored.alert).toEqual(alert)
    expect(stored.firstSeenAt).toBe('2026-12-01T15:00:00.000Z')
    expect(stored.lastSeenAt).toBe('2026-12-01T15:15:00.000Z')
    expect(await repos.inmetAlerts.listAlerts({ activeFrom: '2026-12-03T00:00:00-03:00' })).toHaveLength(0)
  })
})

describe('SqliteIssuedForecastRepository', () => {
  it('guarda a previsão emitida de forma idempotente por ponto e hora', async () => {
    const forecast: RegionForecast = {
      provider: 'open-meteo',
      gridLatitude: -23.5,
      gridLongitude: -46.6,
      timezone: 'America/Sao_Paulo',
      current: null,
      maxRainProbabilityNext2hPercent: 80,
      expectedRainNext2hMm: 12,
      peakRainIntensityNext2hMmPerHour: 9,
      maxRainProbabilityNext6hPercent: 90,
      expectedRainNext6hMm: 20,
      hourly: [{ time: '2026-12-01T15:00', precipitationProbabilityPercent: 80, precipitationMm: 9, weatherCode: 63 }],
    }
    const input = {
      assetId: 'asset-1',
      latitude: -23.5,
      longitude: -46.6,
      issuedAt: '2026-12-01T15:00:00.000Z',
      forecast,
    }

    await repos.issuedForecasts.saveForecast(input)
    await repos.issuedForecasts.saveForecast(input)

    const stored = await repos.issuedForecasts.listForecasts({ assetId: 'asset-1' })
    expect(stored).toEqual([input])
  })
})

describe('SqliteCemadenReadingRepository', () => {
  const reading = (stationId: string, measuredAt: string, lastValueMm: number | null) => ({
    stationId,
    measuredAt,
    fetchedAt: '2026-12-01T18:05:00.000Z',
    lastValueMm,
    acc1hMm: 1.2,
    acc3hMm: null,
    acc6hMm: null,
    acc12hMm: null,
    acc24hMm: null,
    acc48hMm: null,
    acc72hMm: null,
    acc96hMm: null,
  })

  it('guarda uma linha por medição, sem duplicar a mesma leitura relida', async () => {
    const first = await repos.cemadenReadings.saveReadings([
      reading('3085', '2026-12-01T18:00:00.000Z', 0.4),
      reading('3807', '2025-05-09T16:10:00.000Z', 0),
    ])
    expect(first.newCount).toBe(2)

    const second = await repos.cemadenReadings.saveReadings([
      reading('3085', '2026-12-01T18:00:00.000Z', 0.4),
      reading('3085', '2026-12-01T18:10:00.000Z', 1.6),
      reading('3807', '2025-05-09T16:10:00.000Z', 0),
    ])
    expect(second.newCount).toBe(1)

    const luz = await repos.cemadenReadings.listReadings({ stationId: '3085' })
    expect(luz.map((item) => [item.measuredAt, item.lastValueMm])).toEqual([
      ['2026-12-01T18:00:00.000Z', 0.4],
      ['2026-12-01T18:10:00.000Z', 1.6],
    ])
    expect(luz[0]).toMatchObject({ acc1hMm: 1.2, acc3hMm: null })

    const recent = await repos.cemadenReadings.listReadings({ since: '2026-12-01T00:00:00.000Z' })
    expect(recent).toHaveLength(2)
  })
})
