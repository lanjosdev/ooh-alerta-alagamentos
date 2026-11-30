import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegionForecast } from '../providers/forecast-provider.js'
import type { OfficialAlertsProvider } from '../providers/official-alerts-provider.js'
import { InMemoryOohAssetRepository } from '../repositories/in-memory/in-memory-ooh-asset-repository.js'
import { createSqliteRepositories, type StorageRepositories } from '../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../storage/sqlite-database.js'
import {
  buildCgeOccurrenceKey,
  CollectCgeFloodingsService,
  extractCgeWindowBounds,
} from './collect-cge-floodings.js'
import { CollectCgeStationsService } from './collect-cge-stations.js'
import { CollectInmetAlertsService } from './collect-inmet-alerts.js'
import { CollectIssuedForecastsService } from './collect-issued-forecasts.js'
import { CollectSigrcOccurrencesService } from './collect-sigrc-occurrences.js'
import { nextAlignedRun, runCollectorTask, type CollectorTask } from './collector-task.js'

const cgeFixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'providers',
  'cge-sp',
  '__fixtures__',
)

function readCgeFixture(filename: string): string {
  return readFileSync(path.join(cgeFixturesDir, filename), 'utf8')
}

let db: DatabaseSync
let repos: StorageRepositories

beforeEach(() => {
  db = openStorageDatabase(':memory:')
  repos = createSqliteRepositories(db)
})

afterEach(() => {
  db.close()
})

describe('extractCgeWindowBounds e buildCgeOccurrenceKey', () => {
  it('extrai início e fim das janelas textuais do CGE', () => {
    expect(extractCgeWindowBounds('De 9:05 a 10:40')).toEqual({ windowStart: '09:05', windowEnd: '10:40' })
    expect(extractCgeWindowBounds('Desde 16:08')).toEqual({ windowStart: '16:08', windowEnd: null })
    expect(extractCgeWindowBounds(null)).toEqual({ windowStart: null, windowEnd: null })
  })

  it('gera a mesma chave quando só o status e o fim da janela mudam', () => {
    const base = {
      zone: 'Zona Norte',
      neighborhood: 'Santana',
      street: 'PTE DAS BANDEIRAS',
      direction: 'AMBOS',
      reference: 'ALTURA DO N. 296',
      timeWindow: 'Desde 16:08',
      status: 'ativo-transitavel' as const,
      active: true,
      passable: true,
    }
    const closed = { ...base, timeWindow: 'De 16:08 a 17:00', status: 'inativo-transitavel' as const, active: false }

    expect(buildCgeOccurrenceKey('2026-12-01', base, '16:08')).toBe(
      buildCgeOccurrenceKey('2026-12-01', closed, '16:08'),
    )
  })
})

describe('CollectCgeFloodingsService', () => {
  it('guarda a cópia da página e acompanha as ocorrências', async () => {
    const html = readCgeFixture('cge-alagamentos-15-01-2026.html')
    const service = new CollectCgeFloodingsService({
      pages: { fetchFloodingsPage: async () => html },
      repository: repos.cgeFloodingSnapshots,
    })

    const first = await service.execute(new Date('2026-01-15T19:30:00.000Z'))
    const second = await service.execute(new Date('2026-01-15T19:35:00.000Z'))

    expect(first.itemsCount).toBe(4)
    expect(first.message).toContain('4 novos')
    expect(second.message).toContain('0 novos')
    const tracked = await repos.cgeFloodingSnapshots.listTrackedOccurrences()
    expect(tracked).toHaveLength(4)
    expect(tracked.every((item) => item.referenceDate === '2026-01-15')).toBe(true)
    const snapshots = await repos.cgeFloodingSnapshots.listSnapshots()
    expect(snapshots.map((snapshot) => snapshot.changed)).toEqual([true, false])
  })
})

describe('CollectCgeStationsService', () => {
  it('lê os postos da lista, registra falhas por estação e espaça as requisições', async () => {
    const sleepFn = vi.fn(async () => undefined)
    const fetchStationPage = vi.fn(async (stationId: string) => {
      if (stationId === '503') {
        throw new Error('timeout')
      }
      if (stationId === '1000635') {
        return readCgeFixture('cge-estacao-sem-chuva.html')
      }
      return readCgeFixture('cge-estacao-butanta.html')
    })
    const service = new CollectCgeStationsService({
      pages: {
        fetchStationListPage: async () => readCgeFixture('cge-estacoes-meteorologicas.html'),
        fetchStationPage,
      },
      repository: repos.stationReadings,
      delayBetweenStationsMs: 500,
      sleepFn,
    })

    const result = await service.execute(new Date('2026-12-01T15:00:00.000Z'))

    expect(result.itemsCount).toBe(32)
    expect(fetchStationPage).toHaveBeenCalledTimes(32)
    expect(sleepFn).toHaveBeenCalledTimes(31)
    const readings = await repos.stationReadings.listReadings()
    expect(readings.find((reading) => reading.stationId === '503')).toMatchObject({
      status: 'erro',
      errorMessage: 'timeout',
    })
    expect(readings.find((reading) => reading.stationId === '1000635')?.status).toBe('sem-chuva')
    expect(readings.find((reading) => reading.stationId === '1000842')?.status).toBe('ok')
  })

  it('usa o catálogo da capital quando a lista de postos falha', async () => {
    const service = new CollectCgeStationsService({
      pages: {
        fetchStationListPage: async () => {
          throw new Error('fora do ar')
        },
        fetchStationPage: async () => readCgeFixture('cge-estacao-butanta.html'),
      },
      repository: repos.stationReadings,
      delayBetweenStationsMs: 0,
    })

    const result = await service.execute(new Date('2026-12-01T15:00:00.000Z'))
    expect(result.itemsCount).toBe(28)
  })

  it('falha a execução quando nenhuma estação responde', async () => {
    const service = new CollectCgeStationsService({
      pages: {
        fetchStationListPage: async () => '<a href="estacao.jsp?POSTO=1">Um</a>',
        fetchStationPage: async () => {
          throw new Error('fora do ar')
        },
      },
      repository: repos.stationReadings,
      delayBetweenStationsMs: 0,
    })

    await expect(service.execute(new Date())).rejects.toThrow('Nenhuma estação respondeu')
  })
})

describe('CollectSigrcOccurrencesService', () => {
  it('copia as duas camadas e deduplica entre execuções', async () => {
    const service = new CollectSigrcOccurrencesService({
      provider: {
        fetchLayer: async (layer) => ({
          layer,
          numberMatched: 1,
          occurrences: [
            {
              layer,
              id: layer === 'risco_ocorrencia_alagamento' ? '10' : '11',
              occurrenceDate: '2026-02-01Z',
              occurrenceType: null,
              subprefecture: null,
              district: null,
              loadDate: '2026-11-16Z',
              sourceSystem: 'SIGRC',
              longitude: -46.6,
              latitude: -23.5,
              properties: {},
            },
          ],
        }),
      },
      repository: repos.sigrcOccurrences,
    })

    await service.execute(new Date('2026-12-01T12:00:00.000Z'))
    const second = await service.execute(new Date('2026-12-01T18:00:00.000Z'))

    expect(second.message).toContain('0 novas')
    expect(await repos.sigrcOccurrences.listOccurrences()).toHaveLength(2)
    expect(await repos.sigrcOccurrences.listSnapshots()).toHaveLength(4)
  })
})

describe('CollectInmetAlertsService', () => {
  it('consulta os avisos da capital e guarda por id', async () => {
    const getActiveAlerts = vi.fn<OfficialAlertsProvider['getActiveAlerts']>(async () => [
      {
        id: '42',
        code: '42',
        title: 'Acumulado de Chuva',
        severity: 'Perigo Potencial',
        severityRank: 1,
        colorHex: '#FFFE00',
        startsAt: '2026-12-01T10:00:00-03:00',
        endsAt: '2026-12-02T10:00:00-03:00',
        risks: [],
        instructions: [],
        matchedBy: ['ibge'],
      },
    ])
    const service = new CollectInmetAlertsService({
      provider: { providerName: 'inmet', getActiveAlerts },
      repository: repos.inmetAlerts,
    })

    const result = await service.execute(new Date('2026-12-01T15:00:00.000Z'))

    expect(getActiveAlerts).toHaveBeenCalledWith(expect.objectContaining({ ibgeCode: '3550308' }))
    expect(result.message).toContain('1 novos')
    expect(await repos.inmetAlerts.listAlerts()).toHaveLength(1)
  })
})

describe('CollectIssuedForecastsService', () => {
  const forecast: RegionForecast = {
    provider: 'open-meteo',
    gridLatitude: -23.5,
    gridLongitude: -46.6,
    timezone: 'America/Sao_Paulo',
    current: null,
    maxRainProbabilityNext2hPercent: 10,
    expectedRainNext2hMm: 0,
    peakRainIntensityNext2hMmPerHour: 0,
    maxRainProbabilityNext6hPercent: 20,
    expectedRainNext6hMm: 0.2,
    hourly: [],
  }

  it('guarda a previsão emitida para os 7 pontos curados, mesmo com falha parcial', async () => {
    let calls = 0
    const service = new CollectIssuedForecastsService({
      forecastProvider: {
        getHourlyForecast: async () => {
          calls += 1
          if (calls === 1) {
            throw new Error('HTTP 429')
          }
          return forecast
        },
      },
      assetRepository: new InMemoryOohAssetRepository(),
      repository: repos.issuedForecasts,
    })

    const result = await service.execute(new Date('2026-12-01T15:00:42.000Z'))

    expect(result.itemsCount).toBe(6)
    expect(result.message).toContain('HTTP 429')
    const stored = await repos.issuedForecasts.listForecasts()
    expect(stored).toHaveLength(6)
    expect(stored[0].issuedAt).toBe('2026-12-01T15:00:00.000Z')
  })
})

describe('runCollectorTask', () => {
  it('registra sucesso e erro sem propagar a falha', async () => {
    const okTask: CollectorTask = {
      source: 'cge-floodings',
      execute: async () => ({ itemsCount: 3, message: 'ok' }),
    }
    const failingTask: CollectorTask = {
      source: 'cge-stations',
      execute: async () => {
        throw new Error('CGE fora do ar')
      },
    }

    await expect(runCollectorTask(okTask, repos.collectorRuns)).resolves.toMatchObject({ itemsCount: 3 })
    await expect(runCollectorTask(failingTask, repos.collectorRuns)).resolves.toBeNull()

    const [failed] = await repos.collectorRuns.listBySource('cge-stations')
    expect(failed).toMatchObject({ status: 'error', message: 'CGE fora do ar', itemsCount: null })
    expect(await repos.collectorRuns.listBySource('cge-floodings')).toHaveLength(1)
  })

  it('alinha a próxima execução ao relógio', () => {
    expect(nextAlignedRun(new Date('2026-12-01T15:03:20.000Z'), 5).toISOString()).toBe(
      '2026-12-01T15:05:00.000Z',
    )
    expect(nextAlignedRun(new Date('2026-12-01T15:05:00.000Z'), 5).toISOString()).toBe(
      '2026-12-01T15:10:00.000Z',
    )
  })
})
