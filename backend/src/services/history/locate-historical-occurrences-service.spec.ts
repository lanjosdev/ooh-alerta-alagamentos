import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toCgeFloodingObservations } from '../../collector/collect-cge-floodings.js'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { createSqliteRepositories, type StorageRepositories } from '../../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import { LocateHistoricalOccurrencesService } from './locate-historical-occurrences-service.js'
import { buildLocationReport } from './location-report.js'

function point(street: string, reference: string, zone = 'Zona Sudeste'): FloodingPoint {
  return {
    zone,
    neighborhood: 'Ipiranga',
    street,
    direction: 'AMBOS',
    reference,
    timeWindow: 'De 18:26 a 19:44',
    status: 'inativo-intransitavel',
    active: false,
    passable: false,
  }
}

let db: DatabaseSync
let repos: StorageRepositories

beforeEach(async () => {
  db = openStorageDatabase(':memory:')
  repos = createSqliteRepositories(db)
  for (const date of ['2026-01-17', '2026-01-27']) {
    await repos.cgeHistory.saveDay({
      referenceDate: date,
      fetchedAt: '2026-02-01T12:00:00.000Z',
      returnedDate: null,
      rawHtml: '<html></html>',
      observations: toCgeFloodingObservations(date, [
        point('AV DO ESTADO', 'R PRES BATISTA PEREIRA'),
        point('AV DO ESTADO', 'ALTURA DO N. 5000'),
        point('R INEXISTENTE DO TESTE', 'R OUTRA'),
      ]),
    })
  }
})

afterEach(() => {
  db.close()
})

function buildService(now = '2026-02-02T12:00:00.000Z'): LocateHistoricalOccurrencesService {
  return new LocateHistoricalOccurrencesService({
    historyRepository: repos.cgeHistory,
    locationRepository: repos.cgeOccurrenceLocations,
    oohAssetRepository: repos.oohAssets,
    nowFn: () => new Date(now),
  })
}

describe('LocateHistoricalOccurrencesService', () => {
  it('localiza as ocorrências nas áreas dos pontos salvos e guarda as posições', async () => {
    const result = await buildService().execute()

    expect(result).toMatchObject({
      occurrences: 6,
      located: 6,
      skipped: 0,
      byQuality: { trecho: 2, aproximada: 2, fora_do_piloto: 2 },
    })
    const stored = await repos.cgeOccurrenceLocations.listLocations()
    const crossing = stored.find((location) => location.quality === 'trecho')
    expect(crossing?.pointIds).toContain('av-do-estado')
    expect(crossing?.latitude).not.toBeNull()
  })

  it('não refaz o que já está em dia, a não ser com force, e respeita o intervalo', async () => {
    await buildService().execute()
    expect((await buildService().execute()).located).toBe(0)
    expect((await buildService().execute({ force: true })).located).toBe(6)
    expect((await buildService().execute({ from: '2026-01-27', force: true })).located).toBe(3)
  })

  it('apaga a posição quando o dia é recoletado (cascata)', async () => {
    await buildService().execute()
    await repos.cgeHistory.saveDay({
      referenceDate: '2026-01-27',
      fetchedAt: '2026-02-03T12:00:00.000Z',
      returnedDate: null,
      rawHtml: '<html></html>',
      observations: [],
    })
    expect(await repos.cgeOccurrenceLocations.listLocations()).toHaveLength(3)
  })
})

describe('buildLocationReport', () => {
  it('calcula a taxa de não localizadas por ponto e lista os pares recorrentes', async () => {
    await buildService().execute()
    const report = buildLocationReport(
      await repos.cgeHistory.listOccurrences(),
      await repos.cgeOccurrenceLocations.listLocations(),
    )

    expect(report.byQuality).toEqual({ trecho: 2, aproximada: 2, fora_do_piloto: 2 })
    expect(report.pilot).toEqual({ trecho: 2, aproximada: 2, notLocatedRate: 0.5 })
    expect(report.byPoint.find((entry) => entry.pointId === 'av-do-estado')).toMatchObject({
      trecho: 2,
      aproximada: 2,
    })
    expect(report.byNeighborhood[0]).toMatchObject({ neighborhood: 'Ipiranga', trecho: 2, aproximada: 2 })
    expect(report.recurringUnresolved).toEqual([
      expect.objectContaining({
        street: 'AV DO ESTADO',
        reference: 'ALTURA DO N. 5000',
        count: 2,
        reason: 'referencia-numero',
      }),
    ])
  })
})
