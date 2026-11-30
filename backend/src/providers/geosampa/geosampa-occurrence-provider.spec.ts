import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { GeoSampaOccurrenceProvider } from './geosampa-occurrence-provider.js'

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__')
const sampleJson = readFileSync(
  path.join(fixturesDir, 'geosampa-ocorrencia-alagamento-sample.json'),
  'utf8',
)

describe('GeoSampaOccurrenceProvider', () => {
  it('lê a camada inteira em EPSG:4326 e mapeia as propriedades SIGRC', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(sampleJson, { status: 200 }))
    const provider = new GeoSampaOccurrenceProvider({ fetchFn })

    const snapshot = await provider.fetchLayer('risco_ocorrencia_alagamento')

    expect(fetchFn).toHaveBeenCalledTimes(1)
    const requestedUrl = new URL(String(fetchFn.mock.calls[0][0]))
    expect(requestedUrl.searchParams.get('typeNames')).toBe('geoportal:risco_ocorrencia_alagamento')
    expect(requestedUrl.searchParams.get('srsName')).toBe('EPSG:4326')
    expect(requestedUrl.searchParams.get('startIndex')).toBe('0')

    expect(snapshot.numberMatched).toBe(315)
    expect(snapshot.occurrences).toHaveLength(3)
    const [first] = snapshot.occurrences
    expect(first).toMatchObject({
      layer: 'risco_ocorrencia_alagamento',
      occurrenceType: 'ALAGAMENTO',
      sourceSystem: 'SIGRC',
      loadDate: '2026-11-16Z',
    })
    expect(first.id).toMatch(/^\d+$/)
    expect(first.longitude).toBeLessThan(-46)
    expect(first.latitude).toBeLessThan(-23)
    expect(first.properties.cd_identificador).toBe(first.id)
  })

  it('pagina por startIndex até completar o numberMatched', async () => {
    const page = (ids: string[], numberMatched: number): string =>
      JSON.stringify({
        type: 'FeatureCollection',
        numberMatched,
        features: ids.map((id) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [-46.6, -23.5] },
          properties: { cd_identificador: id, dt_ocorrencia: '2026-01-01Z' },
        })),
      })
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(page(['1', '2'], 3)))
      .mockResolvedValueOnce(new Response(page(['3'], 3)))
    const provider = new GeoSampaOccurrenceProvider({ fetchFn, pageSize: 2 })

    const snapshot = await provider.fetchLayer('risco_ocorrencia_inundacao')

    expect(snapshot.occurrences.map((item) => item.id)).toEqual(['1', '2', '3'])
    expect(new URL(String(fetchFn.mock.calls[1][0])).searchParams.get('startIndex')).toBe('2')
  })

  it('falha com mensagem clara quando o WFS responde erro HTTP', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('erro', { status: 503 }))
    const provider = new GeoSampaOccurrenceProvider({ fetchFn })

    await expect(provider.fetchLayer('risco_ocorrencia_alagamento')).rejects.toThrow('HTTP 503')
  })
})
