import { describe, expect, it, vi } from 'vitest'
import { MemoryCache } from '../../lib/cache.js'
import type {
  FloodingMonitorProvider,
  FloodingPoint,
} from '../../providers/flooding-monitor-provider.js'
import type {
  FloodCellsProvider,
  FloodCellsResult,
  FloodSusceptibilityPolygon,
  FloodSusceptibilityProvider,
} from '../../providers/flood-susceptibility-provider.js'
import type { ForecastProvider } from '../../providers/forecast-provider.js'
import type { OfficialAlertsProvider } from '../../providers/official-alerts-provider.js'
import type { RoadGeometryProvider, RoadSegment } from '../../providers/road-geometry-provider.js'
import { InMemoryOohAssetRepository } from '../../repositories/in-memory/in-memory-ooh-asset-repository.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { InMemoryRegionRepository } from '../../repositories/in-memory/in-memory-region-repository.js'
import { NotFoundError } from '../../utils/application-error.js'
import type { StationObservation } from '../alerts/alert-types.js'
import { GetLocationAlertService } from '../alerts/get-location-alert-service.js'
import type { CityEvidenceReader } from '../evidence/city-evidence-routine.js'
import { PreparePointService } from '../points/prepare-point-service.js'
import { SceneOccurrenceScopeBuilder } from '../segments/scene-occurrence-scope.js'
import { SegmentFloodDaysProvider, type SegmentFloodDays } from '../segments/segment-propensity.js'
import { GetPlayerSceneService } from './get-player-scene-service.js'

const PAULISTA_ROADS: RoadSegment[] = [
  {
    osmId: '9001',
    streetName: 'Avenida Paulista',
    highway: 'primary',
    coordinates: [
      [-46.658, -23.562],
      [-46.655, -23.561],
    ],
  },
  {
    osmId: '9002',
    streetName: 'Rua Augusta',
    highway: 'secondary',
    coordinates: [
      [-46.662, -23.558],
      [-46.66, -23.556],
    ],
  },
]

const MANCHA_25: FloodSusceptibilityPolygon = {
  id: 'mancha.1',
  layerName: 'geoportal:mancha_inundacao_25',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-46.6585, -23.5625],
        [-46.6545, -23.5625],
        [-46.6545, -23.5605],
        [-46.6585, -23.5605],
        [-46.6585, -23.5625],
      ],
    ],
  },
}

function floodCellsProvider(cells: FloodSusceptibilityPolygon[]): FloodCellsProvider {
  return {
    providerName: 'geosampa-wfs',
    getFloodCells: vi.fn(async (_bbox, returnPeriodYears): Promise<FloodCellsResult> => {
      const matching =
        returnPeriodYears === 25 ? cells.map((cell) => ({ ...cell, returnPeriodYears })) : []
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
}

/** Preparação que sempre falha (força o caminho rápido do clique livre). */
function failingPreparation(roadGeometryProvider: RoadGeometryProvider): PreparePointService {
  return new PreparePointService({
    roadGeometryProvider: {
      ...roadGeometryProvider,
      getNamedRoadsInBbox: vi.fn(async (): Promise<RoadSegment[]> => {
        throw new Error('Overpass timeout')
      }),
    },
    floodCellsProvider: floodCellsProvider([]),
  })
}

/** Ocorrência da Radial Leste: Av. Alcântara Machado × Av. Salim Farah Maluf, no trecho a ~96 m. */
function radialLesteOccurrence(overrides: Partial<FloodingPoint> = {}): FloodingPoint {
  return {
    zone: 'Zona Leste',
    neighborhood: 'Mooca',
    street: 'AV ALCANTARA MACHADO',
    direction: 'BAIRRO/CENTRO',
    reference: 'AV SALIM FARAH MALUF',
    timeWindow: 'Desde 18:00',
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
    ...overrides,
  }
}

/** Todos os trechos da cena com 5 dias de alagamento em 5 anos (crônicos). */
class AllChronicFloodDays extends SegmentFloodDaysProvider {
  constructor() {
    super(async () => ({ occurrences: [], locations: [], sigrc: [] }))
  }

  override async forScene(asset: OohAsset): Promise<SegmentFloodDays> {
    return new Map(asset.roads.flatMap((road) => (road.segmentId ? [[road.segmentId, 5] as const] : [])))
  }
}

/** Rotina de evidências com chuva forte estável em todas as estações e tempo sem chuva fixo. */
function rainingEvidence(options: { raining: boolean; dryMinutes: number | null }): CityEvidenceReader {
  const observation: StationObservation = {
    stationId: '1000944',
    stationName: 'Mooca',
    network: 'cge',
    distanceMeters: 1500,
    intensityMmPerHour: 30,
    effectiveMmPerHour: 30,
    quarantined: false,
    stableLevel: 1,
    readAt: '2026-11-25T15:00:00-03:00',
  }
  return {
    getLocalObservation: () => (options.raining ? observation : null),
    getDryMinutes: () => options.dryMinutes,
  }
}

function createDeps(options?: {
  /** Ocorrências do CGE no dia (padrão: uma intransitável no trecho a ~96 m da Radial Leste). */
  floodingPoints?: FloodingPoint[]
  failOverpass?: boolean
  failGeoSampa?: boolean
  /** Preparação que não termina dentro da espera do clique (segue em segundo plano). */
  slowPreparation?: boolean
  /** Sem células de mancha na preparação. */
  withoutFloodCells?: boolean
  /** Rotina de evidências (tempo real). */
  cityEvidence?: CityEvidenceReader
  /** Todos os trechos crônicos (base histórica fixa). */
  allChronic?: boolean
}) {
  const cache = new MemoryCache()

  const forecastProvider: ForecastProvider = {
    providerName: 'open-meteo',
    getHourlyForecast: vi.fn(async (lat, lon) => ({
      provider: 'open-meteo',
      gridLatitude: lat,
      gridLongitude: lon,
      timezone: 'America/Sao_Paulo',
      current: null,
      maxRainProbabilityNext2hPercent: 85,
      expectedRainNext2hMm: 18,
      peakRainIntensityNext2hMmPerHour: 16,
      maxRainProbabilityNext6hPercent: 85,
      expectedRainNext6hMm: 22,
      hourly: [],
    })),
    getHistoricalHourly: vi.fn(async (lat, lon, dateIso) => ({
      provider: 'open-meteo-historical',
      dateIso,
      gridLatitude: lat,
      gridLongitude: lon,
      timezone: 'America/Sao_Paulo',
      hourly: [
        {
          time: `${dateIso}T18:00`,
          precipitationProbabilityPercent: 90,
          precipitationMm: 20,
          rainMm: 20,
          weatherCode: 95,
          temperatureC: 23,
          humidityPercent: 90,
          isDay: false,
        },
      ],
    })),
  }

  const officialAlertsProvider: OfficialAlertsProvider = {
    providerName: 'inmet',
    getActiveAlerts: vi.fn(async () => []),
  }

  const floodingMonitorProvider: FloodingMonitorProvider = {
    providerName: 'cge-sp',
    getFloodingPoints: vi.fn(
      async (): Promise<FloodingPoint[]> => options?.floodingPoints ?? [radialLesteOccurrence()],
    ),
    getStationRainfall: vi.fn(async () => null),
  }

  const roadGeometryProvider: RoadGeometryProvider = {
    providerName: 'overpass',
    getNearbyRoads: options?.failOverpass
      ? vi.fn(async (): Promise<RoadSegment[]> => {
          throw new Error('Overpass timeout')
        })
      : vi.fn(async (): Promise<RoadSegment[]> => PAULISTA_ROADS),
    getNamedRoadsInBbox: options?.failOverpass
      ? vi.fn(async (): Promise<RoadSegment[]> => {
          throw new Error('Overpass timeout')
        })
      : options?.slowPreparation
        ? vi.fn(() => new Promise<RoadSegment[]>(() => {}))
        : vi.fn(async (): Promise<RoadSegment[]> => PAULISTA_ROADS),
  }

  const floodSusceptibilityProvider: FloodSusceptibilityProvider = {
    providerName: 'geosampa-wfs',
    getFloodZones: options?.failGeoSampa
      ? vi.fn(async (): Promise<FloodSusceptibilityPolygon[]> => {
          throw new Error('GeoSampa WFS offline')
        })
      : vi.fn(async (): Promise<FloodSusceptibilityPolygon[]> => [MANCHA_25]),
  }
  const cellsProvider = floodCellsProvider(options?.withoutFloodCells ? [] : [MANCHA_25])

  const getLocationAlertService = new GetLocationAlertService({
    regionRepository: new InMemoryRegionRepository(),
    forecastProvider,
    officialAlertsProvider,
    floodingMonitorProvider,
    cache,
    enableSimulationParams: true,
    nowFn: () => new Date('2026-11-25T18:00:00Z'),
    cityEvidence: options?.cityEvidence,
  })

  return {
    service: new GetPlayerSceneService({
      oohAssetRepository: new InMemoryOohAssetRepository(),
      getLocationAlertService,
      roadGeometryProvider,
      floodSusceptibilityProvider,
      preparePointService: new PreparePointService({
        roadGeometryProvider,
        floodCellsProvider: cellsProvider,
      }),
      clickPreparationWaitMs: 50,
      cache,
      occurrenceScopes: options?.allChronic
        ? new SceneOccurrenceScopeBuilder({ segmentFloodDays: new AllChronicFloodDays() })
        : undefined,
    }),
    roadGeometryProvider,
    floodSusceptibilityProvider,
    cellsProvider,
  }
}

describe('GetPlayerSceneService', () => {
  it('resolve ativo curado com a preparação guardada, matching CGE-SP por alias e nome editorial do corredor', async () => {
    const { service, roadGeometryProvider, floodSusceptibilityProvider } = createDeps()

    const scene = await service.execute({
      assetId: 'av-radial-leste',
      date: '2026-01-16',
      time: '18:15',
    })

    expect(scene.assetId).toBe('av-radial-leste')
    expect(scene.targetKind).toBe('asset')
    expect(scene.editorial.corridorName).toBe('Av. Radial Leste')
    expect(scene.editorial.telemetryModeLabel).toBe('REPLAY • 16/01/2026 18:15')
    expect(scene.sources.roadGeometry).toMatchObject({
      provider: 'ponto-preparado',
      status: 'ok',
      cached: true,
      error: null,
    })
    expect(scene.sources.floodSusceptibility).toMatchObject({
      provider: 'geosampa-snapshot',
      status: 'ok',
    })
    expect(scene.preparation.status).toBe('pronta')
    expect(scene.preparation.targetCorridor?.selection).toBe('manual')
    expect(scene.preparation.evaluatedSegmentsCount).toBeGreaterThan(scene.roads.features.length)
    expect(scene.roads.features.every((feature) => feature.properties.segmentId)).toBe(true)
    // A parte fixa vem do armazenamento: nem Overpass nem GeoSampa ao vivo.
    expect(roadGeometryProvider.getNearbyRoads).not.toHaveBeenCalled()
    expect(roadGeometryProvider.getNamedRoadsInBbox).not.toHaveBeenCalled()
    expect(floodSusceptibilityProvider.getFloodZones).not.toHaveBeenCalled()
    expect(scene.roads.features.length).toBeGreaterThan(0)
    expect(
      scene.roads.features.some(
        (feature) =>
          feature.properties.isPrimaryCorridor &&
          feature.properties.matchedCge &&
          feature.properties.riskIntensity === 1,
      ),
    ).toBe(true)
  })

  it('lança NotFoundError para ativo inexistente', async () => {
    const { service } = createDeps()
    await expect(service.execute({ assetId: 'ativo-inexistente' })).rejects.toThrow(NotFoundError)
  })

  it('prepara o clique livre pelo serviço único e marca GeoSampa como skipped fora da Capital SP', async () => {
    const { service, floodSusceptibilityProvider, cellsProvider } = createDeps()

    const spScene = await service.execute({
      lat: -23.5615,
      lon: -46.6565,
    })

    expect(spScene.targetKind).toBe('coordinates')
    expect(spScene.assetId).toBeNull()
    expect(spScene.editorial.corridorName).toBe('Avenida Paulista')
    expect(spScene.preparation.status).toBe('pronta')
    expect(spScene.preparation.targetCorridor).toMatchObject({
      corridorName: 'Avenida Paulista',
      selection: 'automatico',
    })
    expect(spScene.sources.roadGeometry.provider).toBe('ponto-preparado')
    expect(spScene.sources.roadGeometry.status).toBe('ok')
    expect(spScene.sources.floodSusceptibility.status).toBe('ok')
    expect(spScene.geoSampaZonesCount).toBeGreaterThan(0)
    const paulista = spScene.roads.features.filter(
      (feature) => feature.properties.streetName === 'Avenida Paulista',
    )
    expect(paulista.length).toBeGreaterThan(0)
    expect(paulista.every((feature) => feature.properties.role === 'alvo')).toBe(true)
    expect(paulista.some((feature) => feature.properties.inGeoSampaZone)).toBe(true)
    expect(paulista.some((feature) => feature.properties.susceptibility?.grade === 'moderado')).toBe(
      true,
    )

    // Campinas (fora da Capital SP) -> GeoSampa skipped
    const campinasScene = await service.execute({
      lat: -22.9099,
      lon: -47.0626,
    })
    expect(campinasScene.sources.floodSusceptibility.status).toBe('skipped')
    expect(campinasScene.geoSampaZonesCount).toBe(0)
    // Manchas por células paginadas só na Capital (3 períodos); nunca a consulta truncada ao vivo.
    expect(cellsProvider.getFloodCells).toHaveBeenCalledTimes(3)
    expect(floodSusceptibilityProvider.getFloodZones).not.toHaveBeenCalled()
  })

  it('responde com a consulta rápida enquanto a preparação do clique segue em segundo plano', async () => {
    const { service, roadGeometryProvider } = createDeps({ slowPreparation: true })

    const scene = await service.execute({ lat: -23.5615, lon: -46.6565 })

    expect(scene.preparation.status).toBe('em_andamento')
    expect(scene.preparation.targetCorridor).toBeNull()
    expect(scene.sources.roadGeometry.provider).toBe('overpass')
    expect(scene.editorial.corridorName).toBe('Avenida Paulista')
    expect(roadGeometryProvider.getNearbyRoads).toHaveBeenCalledTimes(1)
    expect(roadGeometryProvider.getNamedRoadsInBbox).toHaveBeenCalledTimes(1)
  })

  it('o grau da suscetibilidade não muda o nível da cena (C4)', async () => {
    const graded = await createDeps().service.execute({ lat: -23.5615, lon: -46.6565 })
    const plain = await createDeps({ withoutFloodCells: true }).service.execute({
      lat: -23.5615,
      lon: -46.6565,
    })

    expect(graded.geoSampaZonesCount).toBeGreaterThan(0)
    expect(plain.geoSampaZonesCount).toBe(0)
    expect(graded.decision.severityLevel).toBe(plain.decision.severityLevel)
    expect(graded.decision.riskScore).toBe(plain.decision.riskScore)
    const intensities = (scene: typeof graded) =>
      new Map(
        scene.roads.features.map((feature) => [
          feature.properties.segmentId,
          feature.properties.riskIntensity,
        ]),
      )
    const plainIntensities = intensities(plain)
    for (const [segmentId, riskIntensity] of intensities(graded)) {
      expect(plainIntensities.get(segmentId) ?? 0).toBe(riskIntensity)
    }
  })

  it('degrada graciosamente quando Overpass e GeoSampa falham em clique livre', async () => {
    const { service } = createDeps({ failOverpass: true, failGeoSampa: true })

    const scene = await service.execute({
      lat: -23.5615,
      lon: -46.6565,
    })

    expect(scene.roads).toEqual({ type: 'FeatureCollection', features: [] })
    expect(scene.geoSampaZonesCount).toBe(0)
    expect(scene.editorial.corridorName).toContain('São Paulo')
    expect(scene.sources.roadGeometry.status).toBe('error')
    expect(scene.sources.roadGeometry.error).toContain('Overpass timeout')
    expect(scene.sources.floodSusceptibility.status).toBe('error')
    expect(scene.sources.floodSusceptibility.error).toContain('GeoSampa WFS offline')
    // B-10: sem vias não há como casar ocorrências; a peça não afirma "sem alagamentos".
    expect(scene.editorial.headline).toBe('VIAS INDISPONÍVEIS NO MOMENTO')
    expect(scene.editorial.headline).not.toContain('SEM ALAGAMENTOS')
    expect(scene.editorial.statusNote).toContain('não foram verificados')
  })

  it('acende só o trecho onde a ocorrência está, não a via inteira (B-18)', async () => {
    const { service } = createDeps()
    const scene = await service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })
    const lit = scene.roads.features.filter((feature) => feature.properties.riskIntensity > 0)
    const located = scene.decision.flooding.locatedPoints

    expect(located).toHaveLength(1)
    expect(located[0]?.location).toMatchObject({ quality: 'trecho', effect: 'eleva', ceiling: 3 })
    expect(lit.map((feature) => feature.properties.segmentId)).toEqual(located[0]?.location.segmentIds)
    // A via alvo continua no payload, sem mancha fora do trecho da ocorrência.
    expect(
      scene.roads.features.some(
        (feature) => feature.properties.role === 'alvo' && feature.properties.riskIntensity === 0,
      ),
    ).toBe(true)
  })

  it('CRÍTICO só com intransitável no trecho a até 300 m; transitável leva a ALERTA', async () => {
    const impassable = await createDeps().service.execute({
      assetId: 'av-radial-leste',
      date: '2026-01-16',
      time: '18:15',
    })
    expect(impassable.decision.severityLevel).toBe(3)
    expect(impassable.decision.evidenceOrigin).toBe('confirmado')

    const passable = await createDeps({
      floodingPoints: [radialLesteOccurrence({ status: 'ativo-transitavel', passable: true })],
    }).service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })
    expect(passable.decision.severityLevel).toBe(2)
  })

  it('confirmado visível fora do raio garante ATENÇÃO; fora do quadro ou de outro trecho, só aba técnica', async () => {
    const { service } = createDeps({
      floodingPoints: [
        // No quadro, a ~1,1 km (13/01): ATENÇÃO, nunca CRÍTICO.
        radialLesteOccurrence({ reference: 'R SILVA JARDIM' }),
        // Fora do quadro, a ~1,8 km: aba técnica.
        radialLesteOccurrence({ street: 'R MELO FREIRE', reference: 'R APUCARANA' }),
        // Mesma via em outra parte da cidade (referência fora da área): aba técnica.
        radialLesteOccurrence({ reference: 'PTE DO PIQUERI' }),
      ],
    })
    const scene = await service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })

    expect(scene.decision.severityLevel).toBe(1)
    expect(scene.decision.evidenceOrigin).toBe('confirmado')
    expect(scene.decision.flooding.nearbyPoints).toEqual([])
    expect(scene.decision.flooding.locatedPoints.map((point) => point.location.effect)).toEqual([
      'atencao',
      'tecnica',
    ])

    // Motivo da cena e texto de alagamento, nunca o texto de previsão (B-20, docs/11 §4).
    expect(scene.decision.sceneDriver).toMatchObject({
      kind: 'ocorrencia_fora_do_raio',
      streetName: 'AV ALCANTARA MACHADO',
      locationQuality: 'trecho',
    })
    expect(scene.editorial.headline).toMatch(/^ALAGAMENTO A \d+,\d KM$/)
    expect(scene.editorial.statusNote).toContain('Alagamento na AV ALCANTARA MACHADO (CGE')
    expect(scene.editorial.headline).not.toContain('CHUVA FORTE')
    expect(scene.decision.display.headline).toMatch(/^ALAGAMENTO A \d+,\d KM — /)

    // Confirmado visível fora do raio nunca aparece com o selo NORMAL; o trecho dele fica
    // confirmado no payload.
    const confirmed = scene.roads.features.filter(
      (feature) => feature.properties.segmentState === 'confirmado_intransitavel',
    )
    expect(confirmed.map((feature) => feature.properties.segmentId)).toEqual(
      scene.decision.flooding.locatedPoints[0]?.location.segmentIds,
    )
    expect(confirmed.every((feature) => feature.properties.evidenceOrigin === 'confirmado')).toBe(true)
  })

  it('provável (B-23): trecho crônico com chuva forte medida agora leva a ALERTA, sem mancha', async () => {
    const { service } = createDeps({
      floodingPoints: [],
      allChronic: true,
      cityEvidence: rainingEvidence({ raining: true, dryMinutes: 0 }),
    })
    const scene = await service.execute({ assetId: 'av-radial-leste' })

    expect(scene.decision.severityLevel).toBe(2)
    expect(scene.decision.evidenceOrigin).toBe('provavel')
    expect(scene.decision.sceneDriver).toMatchObject({ kind: 'provavel', locationQuality: 'trecho' })
    expect(scene.decision.flooding.probableSegments.some((segment) => segment.withinRadius)).toBe(true)
    expect(scene.editorial.headline).toBe('CHUVA INTENSA AGORA')
    expect(scene.editorial.statusNote).toMatch(/costuma(m)? alagar: evite\.$/)
    expect(scene.editorial.statusNote).not.toMatch(/próximas horas/)
    expect(scene.decision.display.headline).toMatch(/^CHUVA INTENSA AGORA — /)

    const probable = scene.roads.features.filter((feature) => feature.properties.segmentState === 'provavel')
    expect(probable.length).toBeGreaterThan(0)
    expect(probable.every((feature) => feature.properties.riskIntensity === 0)).toBe(true)
    expect(probable.every((feature) => feature.properties.evidenceOrigin === 'provavel')).toBe(true)
  })

  it('provável não se forma sem a base histórica (trecho sem registro) nem sem chuva medida', async () => {
    const withoutHistory = await createDeps({
      floodingPoints: [],
      cityEvidence: rainingEvidence({ raining: true, dryMinutes: 0 }),
    }).service.execute({ assetId: 'av-radial-leste' })
    expect(withoutHistory.decision.evidenceOrigin).not.toBe('provavel')
    expect(withoutHistory.decision.flooding.probableSegments).toEqual([])

    const dry = await createDeps({
      floodingPoints: [],
      allChronic: true,
      cityEvidence: rainingEvidence({ raining: false, dryMinutes: 120 }),
    }).service.execute({ assetId: 'av-radial-leste' })
    expect(dry.decision.flooding.probableSegments).toEqual([])
    expect(dry.decision.severityLevel).toBeLessThanOrEqual(1)
  })

  it('com provável e confirmado juntos, o confirmado manda no título', async () => {
    const { service } = createDeps({
      floodingPoints: [radialLesteOccurrence({ timeWindow: 'Desde 14:30' })],
      allChronic: true,
      cityEvidence: rainingEvidence({ raining: true, dryMinutes: 0 }),
    })
    const scene = await service.execute({ assetId: 'av-radial-leste' })
    expect(scene.decision.severityLevel).toBe(3)
    expect(scene.decision.evidenceOrigin).toBe('confirmado')
    expect(scene.decision.sceneDriver.kind).toBe('ocorrencia')
    expect(scene.editorial.headline).not.toBe('CHUVA INTENSA AGORA')
  })

  it('confirmado com mais de 6 h: teto ATENÇÃO, e segue citado e pintado (B-44)', async () => {
    const { service } = createDeps({
      floodingPoints: [radialLesteOccurrence({ timeWindow: 'Desde 11:00' })],
    })
    const scene = await service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })
    const [located] = scene.decision.flooding.locatedPoints

    expect(located?.location).toMatchObject({ effect: 'atencao', ceiling: 1, validity: 'prazo_esgotado' })
    expect(scene.decision.severityLevel).toBe(1)
    expect(scene.decision.evidenceOrigin).toBe('confirmado')
    expect(scene.decision.sceneDriver.streetName).toBe('AV ALCANTARA MACHADO')
    expect(scene.roads.features.some((feature) => feature.properties.riskIntensity > 0)).toBe(true)
  })

  it('rebaixa um nível com a ocorrência há mais de 2 h e a estação sem chuva há 60 min (B-44)', async () => {
    // Tempo real às 15:00: ocorrência desde 12:30 (2 h 30).
    const occurrence = radialLesteOccurrence({ timeWindow: 'Desde 12:30' })
    const dry = await createDeps({
      floodingPoints: [occurrence],
      cityEvidence: rainingEvidence({ raining: false, dryMinutes: 75 }),
    }).service.execute({ assetId: 'av-radial-leste' })
    expect(dry.decision.flooding.locatedPoints[0]?.location).toMatchObject({
      effect: 'eleva',
      ceiling: 2,
      validity: 'rebaixado',
    })
    expect(dry.decision.severityLevel).toBe(2)

    const noData = await createDeps({
      floodingPoints: [occurrence],
      cityEvidence: rainingEvidence({ raining: false, dryMinutes: null }),
    }).service.execute({ assetId: 'av-radial-leste' })
    expect(noData.decision.flooding.locatedPoints[0]?.location.validity).toBe('vigente')
    expect(noData.decision.severityLevel).toBe(3)
  })

  it('a força da mancha vem do grau da ocorrência, não do nível da cena (docs/11 §4.1)', async () => {
    // A mesma ocorrência intransitável pinta 1 numa cena CRÍTICO (no raio) e numa cena ATENÇÃO
    // (visível fora do raio); a transitável pinta menos que a intransitável na cena CRÍTICO.
    const critical = await createDeps({
      floodingPoints: [
        radialLesteOccurrence(),
        radialLesteOccurrence({ reference: 'R SILVA JARDIM', status: 'ativo-transitavel', passable: true }),
      ],
    }).service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })
    const attention = await createDeps({
      floodingPoints: [radialLesteOccurrence({ reference: 'R SILVA JARDIM' })],
    }).service.execute({ assetId: 'av-radial-leste', date: '2026-01-16', time: '18:15' })

    expect(critical.decision.severityLevel).toBe(3)
    expect(attention.decision.severityLevel).toBe(1)
    const intensity = (scene: typeof critical, segmentId: string | undefined) =>
      scene.roads.features.find((feature) => feature.properties.segmentId === segmentId)?.properties
        .riskIntensity
    const [nearImpassable, farPassable] = critical.decision.flooding.locatedPoints
    const [farImpassable] = attention.decision.flooding.locatedPoints
    expect(intensity(critical, nearImpassable?.location.segmentIds[0])).toBe(1)
    expect(intensity(critical, farPassable?.location.segmentIds[0])).toBe(0.7)
    expect(intensity(attention, farImpassable?.location.segmentIds[0])).toBe(1)
  })

  it('ignora via sem nome ou via distante (> 150 m) mantendo o fallback regional', async () => {
    const cache = new MemoryCache()
    const roadGeometryProvider: RoadGeometryProvider = {
      providerName: 'overpass',
      getNamedRoadsInBbox: vi.fn(async () => []),
      getNearbyRoads: vi.fn(async (): Promise<RoadSegment[]> => [
        {
          osmId: '8001',
          streetName: 'Via sem nome',
          highway: 'unclassified',
          coordinates: [
            [-46.657, -23.5615],
            [-46.656, -23.5615],
          ],
        },
        {
          osmId: '8002',
          streetName: 'Avenida Distante',
          highway: 'primary',
          coordinates: [
            [-46.6565, -23.565],
            [-46.655, -23.565],
          ],
        },
      ]),
    }

    const alertService = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      forecastProvider: {
        providerName: 'open-meteo',
        getHourlyForecast: vi.fn(async (lat, lon) => ({
          provider: 'open-meteo',
          gridLatitude: lat,
          gridLongitude: lon,
          timezone: 'America/Sao_Paulo',
          current: null,
          maxRainProbabilityNext2hPercent: 10,
          expectedRainNext2hMm: 0,
          peakRainIntensityNext2hMmPerHour: 0,
          maxRainProbabilityNext6hPercent: 10,
          expectedRainNext6hMm: 0,
          hourly: [],
        })),
      },
      officialAlertsProvider: {
        providerName: 'inmet',
        getActiveAlerts: vi.fn(async () => []),
      },
      floodingMonitorProvider: {
        providerName: 'cge-sp',
        getFloodingPoints: vi.fn(async () => []),
        getStationRainfall: vi.fn(async () => null),
      },
      cache,
      nowFn: () => new Date('2026-11-25T18:00:00Z'),
    })

    const service = new GetPlayerSceneService({
      oohAssetRepository: new InMemoryOohAssetRepository(),
      getLocationAlertService: alertService,
      roadGeometryProvider,
      floodSusceptibilityProvider: {
        providerName: 'geosampa-wfs',
        getFloodZones: vi.fn(async () => []),
      },
      preparePointService: failingPreparation(roadGeometryProvider),
      cache,
    })

    const scene = await service.execute({ lat: -23.5615, lon: -46.6565 })
    expect(scene.editorial.corridorName).toBe(scene.decision.location.name)
  })

  it('aplica cooldown negativo após falha no Overpass e retoma após expiração', async () => {
    let nowMs = 1_000_000
    const { floodSusceptibilityProvider } = createDeps()

    const cache = new MemoryCache(() => nowMs)
    const roadGeometryProvider: RoadGeometryProvider = {
      providerName: 'overpass',
      getNamedRoadsInBbox: vi.fn(async () => []),
      getNearbyRoads: vi
        .fn()
        .mockRejectedValueOnce(new Error('Overpass timeout'))
        .mockResolvedValueOnce([
          {
            osmId: '9003',
            streetName: 'Avenida Rebouças',
            highway: 'primary',
            coordinates: [
              [-46.678, -23.563],
              [-46.675, -23.562],
            ],
          },
        ]),
    }

    const alertService = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      forecastProvider: {
        providerName: 'open-meteo',
        getHourlyForecast: vi.fn(async (lat, lon) => ({
          provider: 'open-meteo',
          gridLatitude: lat,
          gridLongitude: lon,
          timezone: 'America/Sao_Paulo',
          current: null,
          maxRainProbabilityNext2hPercent: 10,
          expectedRainNext2hMm: 0,
          peakRainIntensityNext2hMmPerHour: 0,
          maxRainProbabilityNext6hPercent: 10,
          expectedRainNext6hMm: 0,
          hourly: [],
        })),
      },
      officialAlertsProvider: {
        providerName: 'inmet',
        getActiveAlerts: vi.fn(async () => []),
      },
      floodingMonitorProvider: {
        providerName: 'cge-sp',
        getFloodingPoints: vi.fn(async () => []),
        getStationRainfall: vi.fn(async () => null),
      },
      cache,
      nowFn: () => new Date('2026-11-25T18:00:00Z'),
    })

    const cooldownService = new GetPlayerSceneService({
      oohAssetRepository: new InMemoryOohAssetRepository(),
      getLocationAlertService: alertService,
      roadGeometryProvider,
      floodSusceptibilityProvider,
      preparePointService: failingPreparation(roadGeometryProvider),
      cache,
      overpassCooldownMs: 30_000,
      nowFn: () => nowMs,
    })

    // 1. Primeira falha ativa cooldown
    const first = await cooldownService.execute({ lat: -23.5615, lon: -46.6565 })
    expect(first.sources.roadGeometry.status).toBe('error')
    expect(roadGeometryProvider.getNearbyRoads).toHaveBeenCalledTimes(1)

    // 2. Outro ponto dentro do cooldown degrada imediatamente sem chamar Overpass
    nowMs += 5_000
    const second = await cooldownService.execute({ lat: -23.5815, lon: -46.6765 })
    expect(second.sources.roadGeometry.status).toBe('error')
    expect(second.sources.roadGeometry.error).toContain('cooldown')
    expect(roadGeometryProvider.getNearbyRoads).toHaveBeenCalledTimes(1)

    // 3. Após expirar cooldown, volta a consultar Overpass normalmente
    nowMs += 30_000
    const third = await cooldownService.execute({ lat: -23.5815, lon: -46.6765 })
    expect(third.sources.roadGeometry.status).toBe('ok')
    expect(third.roads.features.length).toBeGreaterThan(0)
    expect(roadGeometryProvider.getNearbyRoads).toHaveBeenCalledTimes(2)
  })
})
