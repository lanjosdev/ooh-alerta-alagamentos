import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CgeHistoryDay } from '../repositories/cge-history-repository.js'
import { createSqliteRepositories, type StorageRepositories } from '../repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../storage/sqlite-database.js'
import {
  addDaysIso,
  CollectCgeHistoryService,
  CollectCgeHistoryTask,
  finalCopyThreshold,
  listDatesIso,
  selectDaysToCollect,
  selectRecentDaysToRecollect,
} from './collect-cge-history.js'

const cgeFixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'providers',
  'cge-sp',
  '__fixtures__',
)

/** As fixtures do provedor não trazem o campo de busca; a página real traz a data consultada. */
function pageFor(filename: string, cgeDate: string): string {
  const html = readFileSync(path.join(cgeFixturesDir, filename), 'utf8')
  return `<input type="text" name="dataBusca" value="${cgeDate}" />${html}`
}

function okDay(referenceDate: string, fetchedAt: string): CgeHistoryDay {
  return {
    referenceDate,
    fetchedAt,
    status: 'ok',
    returnedDate: null,
    pointsCount: 0,
    contentHash: 'h',
    errorMessage: null,
  }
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

describe('datas do histórico', () => {
  it('soma dias e lista intervalos inclusive, atravessando o fim do mês e do ano', () => {
    expect(addDaysIso('2025-12-31', 1)).toBe('2026-01-01')
    expect(addDaysIso('2024-03-01', -1)).toBe('2024-02-29')
    expect(listDatesIso('2025-12-30', '2026-01-02')).toEqual([
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
    ])
  })

  it('considera final a cópia feita a partir das 06:00 (São Paulo) do dia seguinte', () => {
    expect(finalCopyThreshold('2026-01-27').toISOString()).toBe('2026-01-28T09:00:00.000Z')
  })

  it('seleciona para a coleta só os dias sem cópia ok, ou todos com refetch', () => {
    const existing: CgeHistoryDay[] = [
      okDay('2026-01-02', '2026-01-10T12:00:00.000Z'),
      { ...okDay('2026-01-03', '2026-01-10T12:00:00.000Z'), status: 'erro' },
    ]
    expect(selectDaysToCollect('2026-01-01', '2026-01-03', existing)).toEqual(['2026-01-01', '2026-01-03'])
    expect(selectDaysToCollect('2026-01-01', '2026-01-03', existing, { refetch: true })).toHaveLength(3)
  })

  it('na coleta diária revisa os últimos 7 dias que ainda não têm cópia final', () => {
    // 28/01/2026 às 10:00 em São Paulo.
    const now = new Date('2026-01-28T13:00:00.000Z')
    const existing: CgeHistoryDay[] = [
      okDay('2026-01-21', '2026-01-25T12:00:00.000Z'),
      okDay('2026-01-22', '2026-01-25T12:00:00.000Z'),
      okDay('2026-01-23', '2026-01-25T12:00:00.000Z'),
      okDay('2026-01-24', '2026-01-25T12:00:00.000Z'),
      // Cópia da madrugada do dia 25 (antes das 06:00): ainda não é final.
      okDay('2026-01-25', '2026-01-26T07:00:00.000Z'),
      okDay('2026-01-26', '2026-01-27T12:00:00.000Z'),
    ]
    expect(selectRecentDaysToRecollect(now, existing)).toEqual(['2026-01-25', '2026-01-27'])
  })
})

describe('CollectCgeHistoryService', () => {
  it('guarda o dia, as ocorrências e o HTML bruto quando a data devolvida confere', async () => {
    const html = pageFor('cge-alagamentos-15-01-2026.html', '15/01/2026')
    const fetchFloodingsPage = vi.fn(async () => html)
    const service = new CollectCgeHistoryService({
      pages: { fetchFloodingsPage },
      repository: repos.cgeHistory,
      nowFn: () => new Date('2026-01-20T12:00:00.000Z'),
    })

    const day = await service.collectDay('2026-01-15')

    expect(fetchFloodingsPage).toHaveBeenCalledWith('15/01/2026')
    expect(day).toMatchObject({ status: 'ok', returnedDate: '15/01/2026', pointsCount: 4 })
    const occurrences = await repos.cgeHistory.listOccurrences({ from: '2026-01-15', to: '2026-01-15' })
    expect(occurrences).toHaveLength(4)
    expect(occurrences[0]?.occurrenceKey.startsWith('2026-01-15|')).toBe(true)
    expect(await repos.cgeHistory.getRawHtml('2026-01-15')).toBe(html)
  })

  it('registra erro quando a página volta para outra data (V-03)', async () => {
    const service = new CollectCgeHistoryService({
      pages: { fetchFloodingsPage: async () => pageFor('cge-alagamentos-15-01-2026.html', '02/12/2026') },
      repository: repos.cgeHistory,
    })

    const day = await service.collectDay('2026-01-15')

    expect(day.status).toBe('erro')
    expect(day.returnedDate).toBe('02/12/2026')
    expect(day.errorMessage).toContain('02/12/2026')
    expect(await repos.cgeHistory.listOccurrences()).toHaveLength(0)
  })

  it('aceita dia sem alagamento e registra falha de rede sem lançar', async () => {
    const empty = new CollectCgeHistoryService({
      pages: { fetchFloodingsPage: async () => pageFor('cge-alagamentos-empty.html', '01/03/2026') },
      repository: repos.cgeHistory,
    })
    expect(await empty.collectDay('2026-03-01')).toMatchObject({ status: 'ok', pointsCount: 0 })

    const offline = new CollectCgeHistoryService({
      pages: {
        fetchFloodingsPage: async () => {
          throw new Error('CGE fora do ar')
        },
      },
      repository: repos.cgeHistory,
    })
    expect(await offline.collectDay('2026-03-02')).toMatchObject({
      status: 'erro',
      errorMessage: 'CGE fora do ar',
    })
  })

  it('não apaga a cópia ok de um dia quando a recoleta falha', async () => {
    const html = pageFor('cge-alagamentos-15-01-2026.html', '15/01/2026')
    let fail = false
    const service = new CollectCgeHistoryService({
      pages: {
        fetchFloodingsPage: async () => {
          if (fail) {
            throw new Error('timeout')
          }
          return html
        },
      },
      repository: repos.cgeHistory,
    })

    await service.collectDay('2026-01-15')
    fail = true
    const day = await service.collectDay('2026-01-15')

    expect(day.status).toBe('ok')
    expect(await repos.cgeHistory.listOccurrences()).toHaveLength(4)
  })
})

describe('CollectCgeHistoryTask (coleta diária D-1)', () => {
  it('coleta os dias recentes sem cópia final, com intervalo entre as chamadas', async () => {
    const requested: string[] = []
    const sleeps: number[] = []
    const task = new CollectCgeHistoryTask({
      pages: {
        fetchFloodingsPage: async (cgeDate?: string) => {
          requested.push(cgeDate ?? 'hoje')
          return pageFor('cge-alagamentos-empty.html', cgeDate ?? '')
        },
      },
      repository: repos.cgeHistory,
      delayMs: 2_500,
      sleepFn: async (ms) => {
        sleeps.push(ms)
      },
    })

    const result = await task.execute(new Date('2026-01-28T13:00:00.000Z'))

    expect(requested).toEqual([
      '21/01/2026',
      '22/01/2026',
      '23/01/2026',
      '24/01/2026',
      '25/01/2026',
      '26/01/2026',
      '27/01/2026',
    ])
    expect(sleeps).toEqual([2_500, 2_500, 2_500, 2_500, 2_500, 2_500])
    expect(result.message).toContain('7 dia(s) coletado(s)')
  })

  it('lança quando todas as coletas falham, para o coletor registrar erro', async () => {
    const task = new CollectCgeHistoryTask({
      pages: {
        fetchFloodingsPage: async () => {
          throw new Error('CGE fora do ar')
        },
      },
      repository: repos.cgeHistory,
      sleepFn: async () => undefined,
    })

    await expect(task.execute(new Date('2026-01-28T13:00:00.000Z'))).rejects.toThrow('todas as coletas falharam')
  })
})
