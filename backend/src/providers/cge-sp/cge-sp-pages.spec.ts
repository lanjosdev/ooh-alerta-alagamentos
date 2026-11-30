import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { CgeSpPagesClient } from './cge-sp-pages.js'
import {
  parseCgeFloodingPageDate,
  parseCgeStationHtml,
  parseCgeStationListHtml,
} from './cge-sp-parser.js'

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__')

function readFixture(filename: string): string {
  return readFileSync(path.join(fixturesDir, filename), 'utf8')
}

describe('CgeSpPagesClient', () => {
  it('monta as URLs das páginas cruas e devolve o HTML decodificado', async () => {
    const fetchFn = vi.fn<typeof fetch>(
      async () =>
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'content-type': 'text/html;charset=UTF-8' },
        }),
    )
    const client = new CgeSpPagesClient({ fetchFn, baseUrl: 'https://cge.test/v3/' })

    await expect(client.fetchFloodingsPage()).resolves.toBe('<html>ok</html>')
    await client.fetchFloodingsPage('15/01/2026')
    await client.fetchStationPage('1000635')
    await client.fetchStationListPage()

    expect(fetchFn.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://cge.test/v3/alagamentos.jsp',
      'https://cge.test/v3/alagamentos.jsp?dataBusca=15%2F01%2F2026&enviaBusca=Buscar',
      'https://cge.test/v3/estacao.jsp?POSTO=1000635',
      'https://cge.test/v3/estacoes-meteorologicas.jsp',
    ])
  })

  it('propaga erro HTTP com o rótulo da página', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('x', { status: 500 }))
    const client = new CgeSpPagesClient({ fetchFn })

    await expect(client.fetchStationListPage()).rejects.toThrow('lista de estações respondeu HTTP 500')
  })
})

describe('parseCgeStationListHtml', () => {
  it('lista os 32 postos da página, inclusive os de municípios vizinhos', () => {
    const stations = parseCgeStationListHtml(readFixture('cge-estacoes-meteorologicas.html'))

    expect(stations).toHaveLength(32)
    expect(new Set(stations.map((station) => station.id)).size).toBe(32)
    expect(stations).toContainEqual({ id: '1000635', name: 'Pinheiros' })
    expect(stations).toContainEqual({ id: '400', name: 'Riacho Grande' })
  })
})

describe('parseCgeStationHtml sem coluna de chuva', () => {
  it('mantém temperatura e umidade e devolve chuva nula', () => {
    const parsed = parseCgeStationHtml(readFixture('cge-estacao-sem-chuva.html'), '1000635')

    expect(parsed).not.toBeNull()
    expect(parsed?.currentPeriodMm).toBeNull()
    expect(parsed?.temperatureC).toBe(19.1)
    expect(parsed?.humidityPercent).toBe(98.9)
  })
})

describe('parseCgeFloodingPageDate', () => {
  it('lê a data devolvida pela página e ignora o marcador vazio', () => {
    expect(
      parseCgeFloodingPageDate('<form><input type="text" name="dataBusca" value="02/02/2005" id="campoBusca"/></form>'),
    ).toBe('02/02/2005')
    expect(parseCgeFloodingPageDate('<input name="dataBusca" value="dd/mm/aaaa"/>')).toBeNull()
    expect(parseCgeFloodingPageDate('<html></html>')).toBeNull()
  })
})
