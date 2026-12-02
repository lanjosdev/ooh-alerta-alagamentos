import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toCgeFloodingObservations } from '../../collector/collect-cge-floodings.js'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import { openStorageDatabase } from '../../storage/sqlite-database.js'
import { createSqliteRepositories, type StorageRepositories } from './sqlite-repositories.js'

const point: FloodingPoint = {
  zone: 'Zona Sudeste',
  neighborhood: 'Ipiranga',
  street: 'AV DO ESTADO',
  direction: 'AMBOS',
  reference: 'R PRES BATISTA PEREIRA',
  timeWindow: 'De 18:26 a 19:44',
  status: 'inativo-intransitavel',
  active: false,
  passable: false,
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

describe('SqliteCgeHistoryRepository', () => {
  it('guarda o dia com as ocorrências e devolve as linhas pelo intervalo', async () => {
    const day = await repos.cgeHistory.saveDay({
      referenceDate: '2026-01-17',
      fetchedAt: '2026-01-20T12:00:00.000Z',
      returnedDate: '17/01/2026',
      rawHtml: '<html>17</html>',
      observations: toCgeFloodingObservations('2026-01-17', [point]),
    })

    expect(day).toMatchObject({ status: 'ok', pointsCount: 1, returnedDate: '17/01/2026' })
    expect(day.contentHash).toMatch(/^[0-9a-f]{64}$/)

    const [occurrence] = await repos.cgeHistory.listOccurrences({ from: '2026-01-17', to: '2026-01-17' })
    expect(occurrence).toMatchObject({
      referenceDate: '2026-01-17',
      street: 'AV DO ESTADO',
      reference: 'R PRES BATISTA PEREIRA',
      timeWindow: 'De 18:26 a 19:44',
      windowStart: '18:26',
      windowEnd: '19:44',
      status: 'inativo-intransitavel',
      passable: false,
    })
    expect(await repos.cgeHistory.listOccurrences({ from: '2026-01-18' })).toHaveLength(0)
    expect(await repos.cgeHistory.getRawHtml('2026-01-17')).toBe('<html>17</html>')
  })

  it('substitui as ocorrências do dia na recoleta', async () => {
    const save = (points: FloodingPoint[]) =>
      repos.cgeHistory.saveDay({
        referenceDate: '2026-01-17',
        fetchedAt: '2026-01-20T12:00:00.000Z',
        returnedDate: '17/01/2026',
        rawHtml: '<html></html>',
        observations: toCgeFloodingObservations('2026-01-17', points),
      })

    await save([point, { ...point, street: 'R PRES BATISTA PEREIRA', reference: 'AV DO ESTADO' }])
    await save([point])

    expect(await repos.cgeHistory.listOccurrences()).toHaveLength(1)
    expect((await repos.cgeHistory.getDay('2026-01-17'))?.pointsCount).toBe(1)
  })

  it('registra o erro de um dia sem cópia e preserva a cópia ok existente', async () => {
    const failed = await repos.cgeHistory.saveDayError({
      referenceDate: '2026-01-18',
      fetchedAt: '2026-01-20T12:00:00.000Z',
      returnedDate: null,
      errorMessage: 'timeout',
    })
    expect(failed).toMatchObject({ status: 'erro', errorMessage: 'timeout', pointsCount: 0 })

    await repos.cgeHistory.saveDay({
      referenceDate: '2026-01-17',
      fetchedAt: '2026-01-20T12:00:00.000Z',
      returnedDate: '17/01/2026',
      rawHtml: '<html></html>',
      observations: toCgeFloodingObservations('2026-01-17', [point]),
    })
    const kept = await repos.cgeHistory.saveDayError({
      referenceDate: '2026-01-17',
      fetchedAt: '2026-01-21T12:00:00.000Z',
      returnedDate: null,
      errorMessage: 'timeout',
    })
    expect(kept).toMatchObject({ status: 'ok', fetchedAt: '2026-01-20T12:00:00.000Z' })

    const days = await repos.cgeHistory.listDays({ from: '2026-01-17', to: '2026-01-18' })
    expect(days.map((day) => `${day.referenceDate}:${day.status}`)).toEqual([
      '2026-01-17:ok',
      '2026-01-18:erro',
    ])
  })
})
