import { describe, expect, it } from 'vitest'
import type { FloodSusceptibilityPolygon } from '../../providers/flood-susceptibility-provider.js'
import type { LiveOccurrenceLocation, LocatedFloodingPoint } from '../alerts/alert-types.js'
import { normalizeStreetName } from '../../utils/street-name.js'
import { calculateRiskIntensity, CONFIRMED_RISK_INTENSITY, matchRoadRisk } from './match-road-risk.js'

function makeLocatedPoint(
  street: string,
  passable: boolean,
  location: Partial<LiveOccurrenceLocation>,
  active: boolean = true,
): LocatedFloodingPoint {
  return {
    zone: 'Zona Oeste',
    neighborhood: 'Pinheiros',
    street,
    direction: 'AMBOS',
    reference: null,
    timeWindow: 'Desde 16:00',
    status: active
      ? passable
        ? 'ativo-transitavel'
        : 'ativo-intransitavel'
      : passable
        ? 'inativo-transitavel'
        : 'inativo-intransitavel',
    active,
    passable,
    location: {
      quality: 'trecho',
      distanceMeters: 50,
      segmentIds: [],
      ceiling: passable ? 2 : 3,
      effect: 'eleva',
      validity: 'vigente',
      withinRadius: true,
      visible: true,
      position: null,
      bearingDegrees: null,
      ...location,
    },
  }
}

const SEGMENT_ROADS = [
  {
    osmId: '1',
    streetName: 'Avenida 23 de Maio',
    highway: 'trunk',
    isPrimaryCorridor: true,
    segmentId: '1:0',
    role: 'alvo' as const,
    distanceMeters: 0,
    inFrame: true,
    coordinates: [
      [-46.64, -23.57],
      [-46.639, -23.571],
    ] as Array<[number, number]>,
  },
  {
    osmId: '1',
    streetName: 'Avenida 23 de Maio',
    highway: 'trunk',
    isPrimaryCorridor: true,
    segmentId: '1:1',
    role: 'alvo' as const,
    distanceMeters: 150,
    inFrame: true,
    coordinates: [
      [-46.639, -23.571],
      [-46.638, -23.572],
    ] as Array<[number, number]>,
  },
  {
    osmId: '2',
    streetName: 'Rua Vizinha',
    highway: 'residential',
    isPrimaryCorridor: false,
    segmentId: '2:0',
    role: 'vizinho' as const,
    distanceMeters: 900,
    inFrame: false,
    coordinates: [
      [-46.63, -23.58],
      [-46.629, -23.581],
    ] as Array<[number, number]>,
  },
]

describe('match-road-risk', () => {
  it('normaliza nomes reais do CGE-SP removendo títulos, sufixos de pista e expandindo prefixos', () => {
    expect(normalizeStreetName('MARGINAL TIETE ASCB CENTRAL')).toBe('MARGINAL TIETE')
    expect(normalizeStreetName('PTE DAS BANDEIRAS SEN ROMEU TUMA')).toBe(
      'PONTE DAS BANDEIRAS ROMEU TUMA',
    )
    expect(normalizeStreetName('AV MARQ DE SAO VICENTE')).toBe('AVENIDA MARQUES DE SAO VICENTE')
    expect(normalizeStreetName('AV ALCANTARA MACHADO')).toBe('AVENIDA ALCANTARA MACHADO')
    expect(normalizeStreetName('Av. Jornalista Roberto Marinho')).toBe('AVENIDA ROBERTO MARINHO')
  })

  it('aplica buffer de 20m para intersectar polígonos pequenos (~86 m²) do GeoSampa', () => {
    // Polígono ~10m x 9m deslocado ~12m ao norte da via (dentro do buffer de 20m)
    const smallGeoSampaZone: FloodSusceptibilityPolygon = {
      id: 'mancha_86m2',
      layerName: 'geoportal:mancha_inundacao_25',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-46.68705, -23.62159],
            [-46.68695, -23.62159],
            [-46.68695, -23.62151],
            [-46.68705, -23.62151],
            [-46.68705, -23.62159],
          ],
        ],
      },
    }

    const result = matchRoadRisk({
      roads: [
        {
          osmId: '1',
          streetName: 'Avenida Jornalista Roberto Marinho',
          highway: 'primary',
          isPrimaryCorridor: true,
          coordinates: [
            [-46.6875, -23.6217],
            [-46.6865, -23.6217],
          ],
        },
        {
          osmId: '2',
          streetName: 'Rua Paralela Distante',
          highway: 'secondary',
          isPrimaryCorridor: false,
          coordinates: [
            [-46.6875, -23.623],
            [-46.6865, -23.623],
          ],
        },
      ],
      locatedPoints: [],
      geoSampaZones: [smallGeoSampaZone],
    })

    expect(result.features[0].properties.inGeoSampaZone).toBe(true)
    // B-07: corredor principal em mancha GeoSampa, sem ocorrência, não ganha mancha de água
    expect(result.features[0].properties.riskIntensity).toBe(0)
    expect(result.features[1].properties.inGeoSampaZone).toBe(false)
    expect(result.features[1].properties.riskIntensity).toBe(0)
  })

  it('pinta só o trecho da ocorrência posicionada, mesmo fora do quadro (B-18)', () => {
    const result = matchRoadRisk({
      roads: SEGMENT_ROADS,
      locatedPoints: [
        makeLocatedPoint('AV VINTE E TRES DE MAIO', false, { segmentIds: ['1:1'] }),
        makeLocatedPoint('R VIZINHA', true, { segmentIds: ['2:0'], distanceMeters: 900, effect: 'atencao', ceiling: 1 }),
      ],
      geoSampaZones: [],
    })
    const byId = Object.fromEntries(
      result.features.map((feature) => [feature.properties.segmentId, feature.properties]),
    )
    expect(byId['1:0']).toMatchObject({ matchedCge: false, riskIntensity: 0 })
    expect(byId['1:1']).toMatchObject({ matchedCge: true, matchedCgeImpassable: true, riskIntensity: 1 })
    // Fora do quadro, mas com ocorrência posicionada: entra no payload com a mancha.
    expect(byId['2:0']).toMatchObject({ matchedCge: true, matchedCgeImpassable: false, riskIntensity: 0.7 })
  })

  it('ocorrência só técnica não pinta, nem no trecho localizado (DEC-11)', () => {
    const result = matchRoadRisk({
      roads: SEGMENT_ROADS,
      locatedPoints: [
        makeLocatedPoint('R VIZINHA', false, { segmentIds: ['2:0'], distanceMeters: 1900, effect: 'tecnica', ceiling: 0 }),
      ],
      geoSampaZones: [],
    })
    for (const feature of result.features) {
      expect(feature.properties).toMatchObject({ matchedCge: false, matchedCgeImpassable: false, riskIntensity: 0 })
    }
  })

  it('aproximada, inativa ou sem trecho não pinta nada (DEC-12)', () => {
    const result = matchRoadRisk({
      roads: SEGMENT_ROADS,
      locatedPoints: [
        makeLocatedPoint('AV VINTE E TRES DE MAIO', false, {
          quality: 'aproximada',
          distanceMeters: null,
          segmentIds: [],
          effect: 'atencao',
          ceiling: 1,
        }),
        makeLocatedPoint('AV VINTE E TRES DE MAIO', false, { segmentIds: ['1:0'] }, false),
      ],
      geoSampaZones: [],
    })
    expect(result.features.every((feature) => feature.properties.riskIntensity === 0)).toBe(true)
    expect(result.features.map((feature) => feature.properties.segmentId)).toEqual(['1:0', '1:1'])
  })

  it('a força vem só do grau: intransitável > transitável, sem depender do nível da cena', () => {
    expect(calculateRiskIntensity({ matchedCge: false, matchedCgeImpassable: false })).toBe(0)
    expect(calculateRiskIntensity({ matchedCge: true, matchedCgeImpassable: false })).toBe(
      CONFIRMED_RISK_INTENSITY.transitavel,
    )
    expect(calculateRiskIntensity({ matchedCge: true, matchedCgeImpassable: true })).toBe(
      CONFIRMED_RISK_INTENSITY.intransitavel,
    )
    expect(CONFIRMED_RISK_INTENSITY.intransitavel).toBeGreaterThan(CONFIRMED_RISK_INTENSITY.transitavel)
  })

  it('no mesmo trecho, a intransitável prevalece sobre a transitável', () => {
    const result = matchRoadRisk({
      roads: SEGMENT_ROADS,
      locatedPoints: [
        makeLocatedPoint('AV VINTE E TRES DE MAIO', true, { segmentIds: ['1:0'] }),
        makeLocatedPoint('AV VINTE E TRES DE MAIO', false, { segmentIds: ['1:0'] }),
      ],
      geoSampaZones: [],
    })
    expect(result.features[0]?.properties).toMatchObject({ matchedCgeImpassable: true, riskIntensity: 1 })
  })
})
