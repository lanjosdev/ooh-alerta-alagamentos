import { describe, expect, it, vi } from 'vitest'
import type {
  FloodCellsProvider,
  FloodCellsResult,
  FloodSusceptibilityPolygon,
} from '../../providers/flood-susceptibility-provider.js'
import type { RoadGeometryProvider, RoadSegment } from '../../providers/road-geometry-provider.js'
import { CURATED_ASSETS_V1 } from '../../repositories/in-memory/in-memory-ooh-asset-repository.js'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import { METERS_PER_DEGREE_LAT } from '../../utils/geometry.js'
import { corridorKeyForSegment } from './anchor-target-corridor.js'
import { MAX_SEGMENT_LENGTH_METERS, PreparePointService } from './prepare-point-service.js'
import { collectProximityStreetNames } from './proximity-street-names.js'

const LAT = -23.56
const LON = -46.65

// Avenida passando pelo ponto (duas pistas com nomes de pista diferentes), transversal, rua
// distante, via de serviço sem nome e uma via fora da área avaliada.
const ROADS: RoadSegment[] = [
  {
    osmId: '1',
    streetName: 'Avenida Teste (pista Central)',
    highway: 'primary',
    coordinates: [
      [-46.66, -23.5601],
      [-46.64, -23.5601],
    ],
  },
  {
    osmId: '2',
    streetName: 'Avenida Teste (Local)',
    highway: 'primary',
    coordinates: [
      [-46.66, -23.5599],
      [-46.64, -23.5599],
    ],
  },
  {
    osmId: '3',
    streetName: 'Rua Transversal',
    highway: 'residential',
    coordinates: [
      [-46.6495, -23.565],
      [-46.6495, -23.555],
    ],
  },
  {
    osmId: '4',
    streetName: 'Rua Distante',
    highway: 'residential',
    coordinates: [
      [-46.66, -23.571],
      [-46.64, -23.571],
    ],
  },
  {
    osmId: '5',
    streetName: 'Via sem nome',
    highway: 'service',
    coordinates: [
      [-46.6501, -23.5602],
      [-46.6501, -23.5598],
    ],
  },
  {
    osmId: '6',
    streetName: 'Rua Muito Longe',
    highway: 'residential',
    coordinates: [
      [-46.55, -23.45],
      [-46.54, -23.45],
    ],
  },
]

const MANCHA_5: FloodSusceptibilityPolygon = {
  id: 'mancha_5.1',
  layerName: 'geoportal:mancha_inundacao_5',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-46.6502, -23.5605],
        [-46.6488, -23.5605],
        [-46.6488, -23.5595],
        [-46.6502, -23.5595],
        [-46.6502, -23.5605],
      ],
    ],
  },
}

function createService(cells: FloodSusceptibilityPolygon[] = [MANCHA_5]) {
  const roadGeometryProvider: RoadGeometryProvider = {
    providerName: 'overpass',
    getNearbyRoads: vi.fn(async () => []),
    getNamedRoadsInBbox: vi.fn(async () => ROADS),
  }
  const floodCellsProvider: FloodCellsProvider = {
    providerName: 'geosampa-wfs',
    getFloodCells: vi.fn(async (_bbox, returnPeriodYears): Promise<FloodCellsResult> => {
      const matching =
        returnPeriodYears === 5 ? cells.map((cell) => ({ ...cell, returnPeriodYears })) : []
      return {
        layerName: `geoportal:mancha_inundacao_${returnPeriodYears}`,
        returnPeriodYears,
        status: 'completo',
        numberMatched: matching.length,
        cells: matching,
        pagesFetched: 1,
        pagesFailed: 0,
        errorMessage: null,
      }
    }),
  }
  return {
    service: new PreparePointService({
      roadGeometryProvider,
      floodCellsProvider,
      nowFn: () => new Date('2026-12-01T12:00:00Z'),
    }),
    roadGeometryProvider,
    floodCellsProvider,
  }
}

function lineLengthMeters(coordinates: ReadonlyArray<readonly [number, number]>): number {
  const cosLat = Math.cos((LAT * Math.PI) / 180)
  let length = 0
  for (let i = 1; i < coordinates.length; i += 1) {
    const a = coordinates[i - 1]
    const b = coordinates[i]
    if (a && b) {
      length += Math.hypot(
        (b[0] - a[0]) * METERS_PER_DEGREE_LAT * cosLat,
        (b[1] - a[1]) * METERS_PER_DEGREE_LAT,
      )
    }
  }
  return length
}

describe('PreparePointService (B-32)', () => {
  it('ancora a via alvo pela linha e agrupa as pistas do corredor', async () => {
    const { service } = createService()
    const prepared = await service.execute({ lat: LAT, lon: LON })

    expect(prepared.preparation.targetCorridor).toMatchObject({
      corridorKeys: ['AVENIDA TESTE'],
      confidence: 'ok',
      selection: 'automatico',
    })
    const target = prepared.roads.filter((road) => road.role === 'alvo')
    expect(new Set(target.map((road) => road.osmId))).toEqual(new Set(['1', '2']))
    expect(target.every((road) => road.isPrimaryCorridor)).toBe(true)
  })

  it('extrai as vias com nome da área avaliada em trechos de até 250 m', async () => {
    const { service, roadGeometryProvider } = createService()
    const prepared = await service.execute({ lat: LAT, lon: LON })

    expect(roadGeometryProvider.getNamedRoadsInBbox).toHaveBeenCalledTimes(1)
    const streets = new Set(prepared.roads.map((road) => road.streetName))
    expect(streets).toContain('Rua Transversal')
    expect(streets).toContain('Rua Distante')
    expect(streets).not.toContain('Rua Muito Longe')
    for (const road of prepared.roads) {
      expect(road.segmentId).toMatch(/^\d+:\d+$/)
      expect(road.distanceMeters).toBeGreaterThanOrEqual(0)
      expect(lineLengthMeters(road.coordinates)).toBeLessThanOrEqual(MAX_SEGMENT_LENGTH_METERS + 1)
    }
  })

  it('a via de serviço sem nome não vira alvo, mesmo sendo a mais próxima', async () => {
    const { service } = createService()
    const prepared = await service.execute({ lat: LAT, lon: LON })
    expect(prepared.roads.some((road) => road.osmId === '5' && road.role === 'alvo')).toBe(false)
    expect(prepared.preparation.targetCorridor.corridorName).toMatch(/^Avenida Teste/)
  })

  it('gradua o trecho na mancha de 5 anos como alto e recorta o trecho baixo', async () => {
    const { service } = createService()
    const prepared = await service.execute({ lat: LAT, lon: LON })
    const graded = prepared.roads.filter((road) => road.susceptibility)

    expect(graded.length).toBeGreaterThan(0)
    expect(graded.every((road) => road.susceptibility?.grade === 'alto')).toBe(true)
    expect(graded.some((road) => road.susceptibility?.lowStretches !== null)).toBe(true)
    expect(prepared.preparation.sources.susceptibility).toMatchObject({
      status: 'completo',
      periods: [
        { returnPeriodYears: 5, status: 'completo', cellsRead: 1 },
        { returnPeriodYears: 25, status: 'completo', cellsRead: 0 },
        { returnPeriodYears: 100, status: 'completo', cellsRead: 0 },
      ],
    })
  })

  it('respeita a via alvo escolhida na revisão (ajuste manual)', async () => {
    const { service } = createService()
    const prepared = await service.execute({
      lat: LAT,
      lon: LON,
      targetCorridorKeys: ['RUA TRANSVERSAL'],
    })
    expect(prepared.preparation.targetCorridor).toMatchObject({
      corridorName: 'Rua Transversal',
      corridorKeys: ['RUA TRANSVERSAL'],
      selection: 'manual',
    })
    expect(
      prepared.roads.filter((road) => road.role === 'alvo').every((road) => road.osmId === '3'),
    ).toBe(true)
  })

  it('fora da Capital não consulta manchas GeoSampa', async () => {
    const { service, floodCellsProvider } = createService()
    const prepared = await service.execute({ lat: -22.9099, lon: -47.0626 })
    expect(floodCellsProvider.getFloodCells).not.toHaveBeenCalled()
    expect(prepared.preparation.sources.susceptibility.status).toBe('fora_da_capital')
  })

  it('paridade (docs/09 §9): ponto salvo e clique livre no mesmo local dão a mesma via alvo e vizinhas', async () => {
    const { service } = createService()
    const saved = await service.execute({ lat: LAT, lon: LON })
    // O clique busca as fontes por um retângulo mais folgado (coordenada arredondada) e monta igual.
    const sources = await service.fetchSources(
      { minLat: LAT - 0.05, maxLat: LAT + 0.05, minLon: LON - 0.05, maxLon: LON + 0.05 },
      { withinCapital: true },
    )
    const click = service.build({ lat: LAT, lon: LON }, sources)

    const summary = (roads: typeof saved.roads) =>
      roads.map((road) => `${road.segmentId}|${road.role}|${road.streetName}`).sort()
    expect(summary(click.roads)).toEqual(summary(saved.roads))
    expect(click.preparation.targetCorridor).toEqual(saved.preparation.targetCorridor)
  })

  it('proximidade: corredor alvo e vias com trecho a até o raio', async () => {
    const { service } = createService()
    const prepared = await service.execute({ lat: LAT, lon: LON })
    const near = collectProximityStreetNames({ roads: prepared.roads }, 300)
    expect(near).toEqual(expect.arrayContaining(['AVENIDA TESTE', 'RUA TRANSVERSAL']))
    expect(near).not.toContain('RUA DISTANTE')
    expect(collectProximityStreetNames({ roads: prepared.roads }, 1_500)).toContain('RUA DISTANTE')
  })
})

describe('revisão 2 dos 7 pontos curados (seed versionado)', () => {
  const v2 = readCuratedPointsV2()

  it('mantém id, nome, câmera, zona e apelidos da revisão 1', () => {
    expect(v2.map((asset) => asset.id)).toEqual(CURATED_ASSETS_V1.map((asset) => asset.id))
    for (const asset of v2) {
      const v1 = CURATED_ASSETS_V1.find((candidate) => candidate.id === asset.id)
      expect(asset).toMatchObject({
        name: v1?.name,
        corridorName: v1?.corridorName,
        zone: v1?.zone,
        camera: v1?.camera,
        aliases: v1?.aliases,
      })
    }
  })

  it('o corredor alvo contém as vias marcadas como alvo na revisão 1', () => {
    for (const asset of v2) {
      const v1 = CURATED_ASSETS_V1.find((candidate) => candidate.id === asset.id)
      const v1Keys = (v1?.roads ?? [])
        .filter((road) => road.isPrimaryCorridor)
        .map((road) => corridorKeyForSegment(road))
      const v2Keys = new Set(asset.preparation?.targetCorridor.corridorKeys)
      for (const key of v1Keys) {
        expect(v2Keys.has(key ?? '')).toBe(true)
      }
      expect(asset.roads.some((road) => road.role === 'alvo' && road.inFrame)).toBe(true)
      expect(asset.preparation?.sources.susceptibility.status).toBe('completo')
    }
  })

  it('todo trecho tem papel, distância e indicação de quadro', () => {
    for (const asset of v2) {
      for (const road of asset.roads) {
        expect(road.segmentId).toBeDefined()
        expect(road.distanceMeters).toBeDefined()
        expect(road.inFrame).toBeDefined()
        expect(road.isPrimaryCorridor).toBe(road.role === 'alvo')
      }
    }
  })
})
