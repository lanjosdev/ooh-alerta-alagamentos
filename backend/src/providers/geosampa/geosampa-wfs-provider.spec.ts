import { describe, expect, it, vi } from 'vitest'
import manchaPage1 from './__fixtures__/geosampa-mancha-5-page-1.json' with { type: 'json' }
import manchaPage2 from './__fixtures__/geosampa-mancha-5-page-2.json' with { type: 'json' }
import geosampaSample from './__fixtures__/geosampa-sample.json' with { type: 'json' }
import {
  GeoSampaWfsProvider,
  bboxAroundPoint,
  buildGeoSampaFloodCellsUrl,
  buildGeoSampaWfsUrl,
} from './geosampa-wfs-provider.js'

const BBOX = bboxAroundPoint(-23.5753, -46.6356, 1500)

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/** Serve as duas páginas da fixture conforme `startIndex` (página de 2 células, total 3). */
function paginatedFetch(options: { failSecondPage?: boolean } = {}) {
  const requested: URL[] = []
  const fetchFn: typeof fetch = vi.fn(async (input) => {
    const url = new URL(String(input))
    requested.push(url)
    const startIndex = Number(url.searchParams.get('startIndex'))
    if (startIndex === 0) {
      return jsonResponse(manchaPage1)
    }
    if (options.failSecondPage) {
      return new Response('Gateway Timeout', { status: 504 })
    }
    return jsonResponse(manchaPage2)
  })
  return { fetchFn, requested }
}

describe('GeoSampaWfsProvider', () => {
  it('monta URL WFS 2.0.0 com bbox na ordem minLat,minLon,maxLat,maxLon,urn:ogc:def:crs:EPSG::4326', () => {
    const generatedUrl = buildGeoSampaWfsUrl(
      'https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs',
      'geoportal:mancha_inundacao_25',
      -23.622,
      -46.685,
      1200,
    )

    const parsed = new URL(generatedUrl)
    expect(parsed.searchParams.get('service')).toBe('WFS')
    expect(parsed.searchParams.get('version')).toBe('2.0.0')
    expect(parsed.searchParams.get('request')).toBe('GetFeature')
    expect(parsed.searchParams.get('typeNames')).toBe('geoportal:mancha_inundacao_25')
    expect(parsed.searchParams.get('outputFormat')).toBe('application/json')
    expect(parsed.searchParams.get('srsName')).toBe('EPSG:4326')
    expect(parsed.searchParams.get('count')).toBe('500')

    const bboxParam = parsed.searchParams.get('bbox')
    expect(bboxParam).not.toBeNull()
    const parts = bboxParam!.split(',')
    expect(parts).toHaveLength(5)

    const [minLatStr, minLonStr, maxLatStr, maxLonStr, crsUrn] = parts
    const minLat = Number(minLatStr)
    const minLon = Number(minLonStr)
    const maxLat = Number(maxLatStr)
    const maxLon = Number(maxLonStr)

    // Latitude em SP fica em ~ -23.6 e longitude em ~ -46.7
    expect(minLat).toBeLessThan(-23.622)
    expect(maxLat).toBeGreaterThan(-23.622)
    expect(minLon).toBeLessThan(-46.685)
    expect(maxLon).toBeGreaterThan(-46.685)
    expect(minLat).toBeGreaterThan(-24)
    expect(maxLon).toBeLessThan(-46)
    expect(crsUrn).toBe('urn:ogc:def:crs:EPSG::4326')
  })

  it('retorna polígonos da camada primária e faz fallback para geoportal:area_inundavel quando primária falha', async () => {
    const calledLayers: string[] = []
    const fetchFn: typeof fetch = vi.fn(async (input) => {
      const url = new URL(String(input))
      const layer = url.searchParams.get('typeNames') ?? ''
      calledLayers.push(layer)

      if (layer === 'geoportal:mancha_inundacao_25') {
        return new Response('Service Unavailable', { status: 503 })
      }

      return new Response(JSON.stringify(geosampaSample), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const provider = new GeoSampaWfsProvider({ fetchFn })
    const zones = await provider.getFloodZones(-23.621, -46.69)

    expect(calledLayers).toEqual([
      'geoportal:mancha_inundacao_25',
      'geoportal:area_inundavel',
    ])
    expect(zones).toHaveLength(1)
    expect(zones[0]).toMatchObject({
      id: 'mancha_inundacao_25.1',
      layerName: 'geoportal:area_inundavel',
      geometry: { type: 'Polygon' },
    })
  })

  it('lida com retorno vazio e propaga erro quando ambas camadas falham', async () => {
    const emptyProvider = new GeoSampaWfsProvider({
      fetchFn: vi.fn(
        async () =>
          new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    })
    await expect(emptyProvider.getFloodZones(-23.55, -46.63)).resolves.toEqual([])

    const failingProvider = new GeoSampaWfsProvider({
      fetchFn: vi.fn(async () => new Response('Error', { status: 500 })),
    })
    await expect(failingProvider.getFloodZones(-23.55, -46.63)).rejects.toThrow('HTTP 500')
  })

  it('marca area_inundavel como fallback grosseiro de 100 anos', async () => {
    const fetchFn: typeof fetch = vi.fn(async (input) => {
      const layer = new URL(String(input)).searchParams.get('typeNames')
      return layer === 'geoportal:mancha_inundacao_25'
        ? new Response('Error', { status: 500 })
        : jsonResponse(geosampaSample)
    })
    const zones = await new GeoSampaWfsProvider({ fetchFn }).getFloodZones(-23.621, -46.69)
    expect(zones[0]).toMatchObject({ returnPeriodYears: 100, maxDepthMeters: null, coarse: true })
  })
})

describe('GeoSampaWfsProvider.getFloodCells', () => {
  it('monta a página só com geometria e profundidade, paginando por startIndex', () => {
    const parsed = new URL(
      buildGeoSampaFloodCellsUrl(
        'https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs',
        'geoportal:mancha_inundacao_5',
        BBOX,
        2000,
        1000,
      ),
    )
    expect(parsed.searchParams.get('typeNames')).toBe('geoportal:mancha_inundacao_5')
    expect(parsed.searchParams.get('propertyName')).toBe('ge_poligono,qt_profundidade_maxima')
    expect(parsed.searchParams.get('count')).toBe('1000')
    expect(parsed.searchParams.get('startIndex')).toBe('2000')
    expect(parsed.searchParams.get('bbox')).toBe(
      `${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon},urn:ogc:def:crs:EPSG::4326`,
    )
  })

  it('lê as 2 páginas até numberMatched e devolve status completo', async () => {
    const { fetchFn, requested } = paginatedFetch()
    const provider = new GeoSampaWfsProvider({ fetchFn, cellsPageSize: 2, cellsRetryDelayMs: 0 })

    const result = await provider.getFloodCells(BBOX, 5)

    expect(requested.map((url) => url.searchParams.get('startIndex'))).toEqual(['0', '2'])
    expect(requested.every((url) => url.searchParams.get('typeNames') === 'geoportal:mancha_inundacao_5')).toBe(true)
    expect(result).toMatchObject({
      layerName: 'geoportal:mancha_inundacao_5',
      returnPeriodYears: 5,
      status: 'completo',
      numberMatched: 3,
      pagesFetched: 2,
      pagesFailed: 0,
      errorMessage: null,
    })
    expect(result.cells.map((cell) => cell.maxDepthMeters)).toEqual([0.25, 0.357, null])
    expect(result.cells.every((cell) => cell.returnPeriodYears === 5)).toBe(true)
  })

  it('devolve parcial quando uma página seguinte falha, mantendo as células lidas', async () => {
    const { fetchFn } = paginatedFetch({ failSecondPage: true })
    const provider = new GeoSampaWfsProvider({ fetchFn, cellsPageSize: 2, cellsRetryDelayMs: 0 })

    const result = await provider.getFloodCells(BBOX, 25)

    expect(result.status).toBe('parcial')
    expect(result.layerName).toBe('geoportal:mancha_inundacao_25')
    expect(result.cells).toHaveLength(2)
    expect(result.pagesFailed).toBe(1)
    expect(result.errorMessage).toContain('HTTP 504')
  })

  it('devolve erro sem lançar quando a primeira página falha', async () => {
    const fetchFn = vi.fn(async () => new Response('Error', { status: 503 }))
    const provider = new GeoSampaWfsProvider({ fetchFn, cellsRetryDelayMs: 0 })

    const result = await provider.getFloodCells(BBOX, 100)

    // 1 tentativa + 1 nova tentativa.
    expect(fetchFn).toHaveBeenCalledTimes(2)

    expect(result).toMatchObject({
      layerName: 'geoportal:mancha_inundacao_100',
      status: 'erro',
      numberMatched: null,
      cells: [],
      pagesFetched: 0,
    })
  })

  it('tenta de novo uma página que falhou uma vez', async () => {
    let calls = 0
    const fetchFn: typeof fetch = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        throw new TypeError('fetch failed: other side closed')
      }
      return jsonResponse({ ...manchaPage2, numberMatched: 1 })
    })
    const provider = new GeoSampaWfsProvider({ fetchFn, cellsRetryDelayMs: 0 })

    const result = await provider.getFloodCells(BBOX, 5)

    expect(result.status).toBe('completo')
    expect(result.cells).toHaveLength(1)
    expect(calls).toBe(2)
  })

  it('respeita o limite de concorrência nas páginas seguintes', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const fetchFn: typeof fetch = vi.fn(async (input) => {
      const startIndex = Number(new URL(String(input)).searchParams.get('startIndex'))
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return jsonResponse({
        type: 'FeatureCollection',
        numberMatched: 10,
        features: [
          {
            type: 'Feature',
            id: `c.${startIndex}`,
            geometry: manchaPage2.features[0]?.geometry,
            properties: { qt_profundidade_maxima: 0.1 },
          },
        ],
      })
    })
    const provider = new GeoSampaWfsProvider({ fetchFn, cellsPageSize: 1, cellsConcurrency: 3 })

    const result = await provider.getFloodCells(BBOX, 5)

    expect(result.status).toBe('completo')
    expect(result.cells).toHaveLength(10)
    expect(maxInFlight).toBeLessThanOrEqual(3)
  })

  it('conta células por resultType=hits lendo numberMatched do XML', async () => {
    const fetchFn: typeof fetch = vi.fn(async (input) => {
      expect(new URL(String(input)).searchParams.get('resultType')).toBe('hits')
      return new Response('<wfs:FeatureCollection numberMatched="3623" numberReturned="0"/>', {
        status: 200,
      })
    })
    await expect(new GeoSampaWfsProvider({ fetchFn }).countFloodCells(BBOX, 25)).resolves.toBe(3623)
  })
})
