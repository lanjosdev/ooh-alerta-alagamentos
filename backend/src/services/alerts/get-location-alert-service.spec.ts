import { describe, expect, it, vi } from 'vitest'
import { MemoryCache } from '../../lib/cache.js'
import type {
  FloodingMonitorProvider,
  FloodingPoint,
  StationRainfall,
} from '../../providers/flooding-monitor-provider.js'
import type {
  ForecastProvider,
  HistoricalForecastDay,
  RegionForecast,
} from '../../providers/forecast-provider.js'
import type {
  OfficialAlertsProvider,
  OfficialWeatherAlert,
} from '../../providers/official-alerts-provider.js'
import { InMemoryRegionRepository } from '../../repositories/in-memory/in-memory-region-repository.js'
import { BadRequestError, NotFoundError } from '../../utils/application-error.js'
import { PilotRoadIndex } from '../history/locate-cge-occurrence.js'
import type { SceneOccurrenceScope } from '../segments/locate-live-occurrences.js'
import type { SceneSegment } from '../segments/probable-segments.js'
import type { SegmentSimulationMode } from './alert-types.js'
import { GetLocationAlertService } from './get-location-alert-service.js'

function createStubProviders() {
  const forecastData: RegionForecast = {
    provider: 'open-meteo',
    gridLatitude: -23.58,
    gridLongitude: -46.75,
    timezone: 'America/Sao_Paulo',
    current: null,
    maxRainProbabilityNext2hPercent: 80,
    expectedRainNext2hMm: 18,
    peakRainIntensityNext2hMmPerHour: 12,
    maxRainProbabilityNext6hPercent: 80,
    expectedRainNext6hMm: 22,
    hourly: [],
  }

  const officialAlertsData: OfficialWeatherAlert[] = [
    {
      id: '56489',
      code: 'urn:oid:test',
      title: 'Chuvas Intensas',
      severity: 'Perigo Potencial',
      severityRank: 1,
      colorHex: '#FFFE00',
      startsAt: '2026-11-23 09:30',
      endsAt: '2026-11-23 23:59',
      risks: ['Alagamento'],
      instructions: ['Evite áreas de risco'],
      matchedBy: ['ibge'],
    },
  ]

  const floodingPointsData: FloodingPoint[] = [
    {
      zone: 'Zona Oeste',
      neighborhood: 'Butantã',
      street: 'AV CORIFEU DE AZEVEDO MARQUES',
      direction: 'AMBOS',
      reference: 'N 1200',
      timeWindow: 'Desde 16:00',
      status: 'ativo-intransitavel',
      active: true,
      passable: false,
    },
    {
      zone: 'Zona Norte',
      neighborhood: 'Santana',
      street: 'AV CRUZEIRO DO SUL',
      direction: 'AMBOS',
      reference: 'METRO',
      timeWindow: 'Desde 16:05',
      status: 'ativo-intransitavel',
      active: true,
      passable: false,
    },
  ]

  const stationData: StationRainfall = {
    stationId: '1000842',
    stationName: 'Butantã',
    currentPeriodMm: 14.2,
    previousPeriodMm: 4.0,
    recentDeltaMm: null,
    resetTime: '10:00:00',
    temperatureC: 23.4,
    humidityPercent: 88,
  }

  const historicalDay: HistoricalForecastDay = {
    provider: 'open-meteo-historical',
    dateIso: '2025-01-24',
    gridLatitude: -23.58,
    gridLongitude: -46.75,
    timezone: 'America/Sao_Paulo',
    hourly: [
      {
        time: '2025-01-24T12:00',
        precipitationProbabilityPercent: 10,
        precipitationMm: 0,
        rainMm: 0,
        weatherCode: 2,
        temperatureC: 28,
        humidityPercent: 55,
        isDay: true,
      },
      {
        time: '2025-01-24T19:00',
        precipitationProbabilityPercent: 80,
        precipitationMm: 6.5,
        rainMm: 6.5,
        weatherCode: 80,
        temperatureC: 24,
        humidityPercent: 84,
        isDay: false,
      },
      {
        time: '2025-01-24T20:00',
        precipitationProbabilityPercent: 95,
        precipitationMm: 22.0,
        rainMm: 22.0,
        weatherCode: 95,
        temperatureC: 22,
        humidityPercent: 92,
        isDay: false,
      },
      {
        time: '2025-01-24T21:00',
        precipitationProbabilityPercent: 70,
        precipitationMm: 4.0,
        rainMm: 4.0,
        weatherCode: 61,
        temperatureC: 21.5,
        humidityPercent: 90,
        isDay: false,
      },
    ],
  }

  const forecastProvider: ForecastProvider = {
    providerName: 'open-meteo',
    getHourlyForecast: vi.fn(async () => forecastData),
    getHistoricalHourly: vi.fn(async (_lat, _lon, dateIso) => ({
      ...historicalDay,
      dateIso,
      hourly: historicalDay.hourly.map((point) => ({
        ...point,
        time: `${dateIso}${point.time.slice(10)}`,
      })),
    })),
  }

  const officialAlertsProvider: OfficialAlertsProvider = {
    providerName: 'inmet',
    getActiveAlerts: vi.fn(async () => officialAlertsData),
  }

  const floodingMonitorProvider: FloodingMonitorProvider = {
    providerName: 'cge-sp',
    getFloodingPoints: vi.fn(async () => floodingPointsData),
    getStationRainfall: vi.fn(async (stationId: string) => ({
      ...stationData,
      stationId,
    })),
  }

  return {
    forecastProvider,
    officialAlertsProvider,
    floodingMonitorProvider,
  }
}

describe('GetLocationAlertService', () => {
  it('consulta região existente, cruza todas as fontes e trata a ocorrência no bairro como aproximada (B-45)', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      enableSimulationParams: true,
      ...stubs,
    })

    const decision = await service.execute({ mode: 'region', regionId: 'zona-oeste-butanta' })

    expect(decision.location).toMatchObject({
      id: 'zona-oeste-butanta',
      zone: 'Zona Oeste',
      cgeStationId: '1000842',
      cgeStationName: 'Butantã',
    })
    // Intransitável no bairro da região: aproximada, no máximo ATENÇÃO (mesma regra da cena).
    expect(decision.severityLevel).toBe(1)
    expect(decision.severityLabel).toBe('ATENCAO')
    expect(decision.evidenceOrigin).toBe('confirmado')
    expect(decision.sceneDriver).toMatchObject({
      kind: 'ocorrencia_aproximada',
      streetName: 'AV CORIFEU DE AZEVEDO MARQUES',
      distanceMeters: null,
    })
    expect(decision.flooding.locatedPoints.map((point) => point.location)).toEqual([
      expect.objectContaining({ quality: 'aproximada', ceiling: 1, effect: 'atencao' }),
    ])
    expect(decision.flooding.nearbyPoints).toEqual([])
    expect(decision.display.headline).toBe('ALAGAMENTO REGISTRADO — Butantã')
    expect(decision.triggerOverride).toBe(true)
    expect(decision.flooding.activeInZoneCount).toBe(1)
    expect(decision.flooding.pointsInZone.map((p) => p.street)).toEqual([
      'AV CORIFEU DE AZEVEDO MARQUES',
    ])
    expect(decision.sources.forecast.status).toBe('ok')
    expect(decision.sources.officialAlerts.status).toBe('ok')
    expect(decision.sources.floodingMonitor.status).toBe('ok')
  })

  it('lança NotFoundError para região inexistente', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      ...stubs,
    })

    await expect(service.execute({ mode: 'region', regionId: 'desconhecida' })).rejects.toThrow(
      NotFoundError,
    )
  })

  it('resolve coordenadas em bairro da Capital SP (Vila Leopoldina) para estação Lapa e aciona CGE-SP', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      ...stubs,
    })

    const decision = await service.execute({
      mode: 'coordinates',
      lat: -23.5317,
      lon: -46.7294,
    })

    expect(decision.location).toMatchObject({
      ibgeCode: '3550308',
      zone: 'Zona Oeste',
      cgeStationId: '1000848',
      cgeStationName: 'Lapa',
      // B-17: sem peso calculado, a região fica na base (C11), não mais no valor manual.
      historicalRiskWeight: 0.75,
    })
    expect(stubs.floodingMonitorProvider.getFloodingPoints).toHaveBeenCalledTimes(1)
    expect(stubs.floodingMonitorProvider.getStationRainfall).toHaveBeenCalledWith('1000848')
    expect(decision.sources.floodingMonitor.status).toBe('ok')
  })

  it('usa o peso histórico calculado do ponto preparado na coordenada, sem mudar o nível (B-17)', async () => {
    const build = (pointHistoricalWeight?: () => Promise<number | null>) =>
      new GetLocationAlertService({
        regionRepository: new InMemoryRegionRepository(),
        cache: new MemoryCache(),
        pointHistoricalWeight,
        ...createStubProviders(),
      })

    const weighted = await build(async () => 0.95).execute({ mode: 'coordinates', lat: -23.5317, lon: -46.7294 })
    const base = await build().execute({ mode: 'coordinates', lat: -23.5317, lon: -46.7294 })

    expect(weighted.location.historicalRiskWeight).toBe(0.95)
    expect(base.location.historicalRiskWeight).toBe(0.75)
    expect(weighted.severityLevel).toBe(base.severityLevel)
  })

  it('executa em modo multi-município fora da Capital SP sem chamar CGE-SP (status skipped)', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      ...stubs,
    })

    const decision = await service.execute({
      mode: 'coordinates',
      lat: -22.9099,
      lon: -47.0626,
    })

    expect(decision.location).toMatchObject({
      ibgeCode: null,
      zone: null,
      cgeStationId: null,
      historicalRiskWeight: 0.5,
    })
    expect(stubs.floodingMonitorProvider.getFloodingPoints).not.toHaveBeenCalled()
    expect(stubs.floodingMonitorProvider.getStationRainfall).not.toHaveBeenCalled()
    expect(decision.sources.floodingMonitor.status).toBe('skipped')
    expect(decision.sources.forecast.status).toBe('ok')
    expect(decision.sources.officialAlerts.status).toBe('ok')
  })

  it('bloqueia apenas simulate quando ENABLE_SIMULATION_PARAMS=false, mantendo replay histórico sempre habilitado', async () => {
    const stubs = createStubProviders()
    const disabledService = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      enableSimulationParams: false,
      nowFn: () => new Date('2026-11-25T15:00:00Z'),
      ...stubs,
    })

    await expect(
      disabledService.execute({
        mode: 'region',
        regionId: 'centro-se',
        simulate: 'critical',
      }),
    ).rejects.toThrow(BadRequestError)

    const historicalAllowed = await disabledService.execute({
      mode: 'region',
      regionId: 'centro-se',
      cgeDate: '15/01/2026',
    })
    expect(historicalAllowed.temporal.mode).toBe('historical')
    expect(historicalAllowed.temporal.date).toBe('2026-01-15')
    expect(historicalAllowed.flooding.cgeDate).toBe('15/01/2026')

    const enabledService = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      enableSimulationParams: true,
      nowFn: () => new Date('2026-11-25T15:00:00Z'),
      ...stubs,
    })

    const simulated = await enabledService.execute({
      mode: 'region',
      regionId: 'centro-se',
      simulate: 'critical',
      cgeDate: '15/01/2026',
    })

    expect(simulated.simulated).toBe(true)
    expect(simulated.temporal.mode).toBe('simulated')
    expect(simulated.severityLevel).toBe(3)
    expect(simulated.flooding.cgeDate).toBe('15/01/2026')
  })

  it('reconstrói replay histórico com date/time, isola caches e marca INMET e estação CGE como skipped/null', async () => {
    const stubs = createStubProviders()
    vi.mocked(stubs.floodingMonitorProvider.getFloodingPoints).mockResolvedValue([
      {
        zone: 'Zona Oeste',
        neighborhood: 'Pinheiros',
        street: 'AV MARGINAL PINHEIROS',
        direction: 'AMBOS',
        reference: 'PTE ESTAIADA',
        timeWindow: 'De 19:50 a 21:15',
        status: 'inativo-intransitavel',
        active: false,
        passable: false,
      },
    ])

    const cache = new MemoryCache()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache,
      enableSimulationParams: false,
      nowFn: () => new Date('2026-11-25T15:00:00Z'),
      ...stubs,
    })

    // Sem time: resolve automaticamente para o minuto de pico do CGE (19:50)
    const peakDecision = await service.execute({
      mode: 'region',
      regionId: 'zona-oeste-pinheiros',
      date: '2025-01-24',
    })

    expect(peakDecision.temporal).toEqual({
      mode: 'historical',
      date: '2025-01-24',
      time: null,
      resolvedTime: '19:50',
      referenceAt: '2025-01-24T19:50:00-03:00',
    })
    expect(peakDecision.flooding.cgeDate).toBe('24/01/2025')
    expect(peakDecision.flooding.activeInZoneCount).toBe(1)
    expect(peakDecision.flooding.pointsInZone[0].status).toBe('ativo-intransitavel')
    expect(peakDecision.flooding.stationRainfall).toBeNull()
    expect(peakDecision.officialAlerts).toEqual([])
    expect(peakDecision.sources.officialAlerts.status).toBe('skipped')
    expect(peakDecision.sources.forecast.provider).toBe('open-meteo-historical')
    expect(stubs.floodingMonitorProvider.getStationRainfall).not.toHaveBeenCalled()
    expect(stubs.officialAlertsProvider.getActiveAlerts).not.toHaveBeenCalled()

    // Isolamento: saúde do provedor em tempo real não foi alterada pela consulta histórica
    expect(cache.getProviderHealth('open-meteo').status).toBe('unknown')
    expect(cache.getProviderHealth('open-meteo-historical').status).toBe('ok')

    // Fora da janela (18:00): ponto CGE permanece inativo-intransitavel
    const offWindowDecision = await service.execute({
      mode: 'region',
      regionId: 'zona-oeste-pinheiros',
      date: '2025-01-24',
      time: '18:00',
    })
    expect(offWindowDecision.temporal.resolvedTime).toBe('18:00')
    expect(offWindowDecision.flooding.activeInZoneCount).toBe(0)
    expect(offWindowDecision.flooding.pointsInZone[0].status).toBe('inativo-intransitavel')
  })

  it('quando CGE histórico está vazio no dia, usa pico de precipitação Open-Meteo (ou 12:00 se seco)', async () => {
    const stubs = createStubProviders()
    vi.mocked(stubs.floodingMonitorProvider.getFloodingPoints).mockResolvedValue([])

    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date('2026-11-25T15:00:00Z'),
      ...stubs,
    })

    const rainyPeak = await service.execute({
      mode: 'region',
      regionId: 'centro-se',
      date: '2025-01-24',
    })
    expect(rainyPeak.temporal.resolvedTime).toBe('20:00')

    vi.mocked(stubs.forecastProvider.getHistoricalHourly!).mockResolvedValueOnce({
      provider: 'open-meteo-historical',
      dateIso: '2025-01-10',
      gridLatitude: -23.55,
      gridLongitude: -46.63,
      timezone: 'America/Sao_Paulo',
      hourly: [
        {
          time: '2025-01-10T10:00',
          precipitationProbabilityPercent: 0,
          precipitationMm: 0,
          rainMm: 0,
          weatherCode: 1,
          temperatureC: 27,
          humidityPercent: 55,
          isDay: true,
        },
      ],
    })

    const dryDay = await service.execute({
      mode: 'region',
      regionId: 'centro-se',
      date: '2025-01-10',
    })
    expect(dryDay.temporal.resolvedTime).toBe('12:00')
  })

  it('rejeita date no futuro, time sem date e date+cgeDate juntos com BadRequestError', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date('2026-11-25T15:00:00Z'),
      ...stubs,
    })

    await expect(
      service.execute({ mode: 'region', regionId: 'centro-se', date: '2026-12-01' }),
    ).rejects.toThrow(BadRequestError)

    await expect(
      service.execute({ mode: 'region', regionId: 'centro-se', time: '20:00' }),
    ).rejects.toThrow(BadRequestError)

    await expect(
      service.execute({
        mode: 'region',
        regionId: 'centro-se',
        date: '2025-01-24',
        cgeDate: '24/01/2025',
      }),
    ).rejects.toThrow(BadRequestError)
  })

  it('degrada graciosamente quando um provedor falha sem derrubar os demais dados', async () => {
    const stubs = createStubProviders()
    vi.mocked(stubs.officialAlertsProvider.getActiveAlerts).mockRejectedValueOnce(
      new Error('INMET timeout'),
    )

    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      ...stubs,
    })

    const decision = await service.execute({ mode: 'region', regionId: 'zona-oeste-butanta' })

    expect(decision.sources.officialAlerts).toMatchObject({
      provider: 'inmet',
      status: 'error',
      error: 'INMET timeout',
    })
    expect(decision.officialAlerts).toEqual([])
    expect(decision.sources.forecast.status).toBe('ok')
    expect(decision.sources.floodingMonitor.status).toBe('ok')
    expect(decision.severityLevel).toBe(1)
  })

  it('na cena, a ocorrência sem posição no bairro do local só garante ATENÇÃO; as demais ficam na aba técnica', async () => {
    const stubs = createStubProviders()
    let nowMs = Date.parse('2026-11-23T18:00:00Z')
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date(nowMs),
      ...stubs,
    })
    const coordinates = { mode: 'coordinates' as const, lat: -23.5672, lon: -46.729 }

    // Estabilidade (B-06 v1): a previsão forte só vale depois de 10 min sustentada.
    const firstLook = await service.execute(coordinates)
    expect(firstLook.severityLevel).toBe(0)
    expect(firstLook.reasons.join(' ')).toContain('aguardando confirmação')
    nowMs += 10 * 60_000

    const withoutScene = await service.execute(coordinates)
    expect(withoutScene.flooding.activeInZoneCount).toBe(1)
    expect(withoutScene.flooding.nearbyPoints).toEqual([])
    expect(withoutScene.severityLevel).toBe(1)
    expect(withoutScene.evidenceOrigin).toBe('previsao')

    // Cena sem preparação (vias da consulta rápida): a ocorrência casa só pelo nome, sem posição.
    const sceneScope = (streetNames: string[], neighborhoods: string[]): SceneOccurrenceScope => ({
      latitude: coordinates.lat,
      longitude: coordinates.lon,
      roadIndex: new PilotRoadIndex([]),
      neighborhoods,
      fallbackStreetNames: streetNames,
      visibleSegmentIds: new Set(),
    })

    const otherStreets = await service.execute({
      ...coordinates,
      scene: { occurrenceScope: Promise.resolve(sceneScope(['RUA TEODORO SAMPAIO'], ['Butantã'])) },
    })
    expect(otherStreets.severityLevel).toBe(1)
    expect(otherStreets.evidenceOrigin).toBe('previsao')
    expect(otherStreets.flooding.locatedPoints).toEqual([])

    const otherNeighborhood = await service.execute({
      ...coordinates,
      scene: { occurrenceScope: sceneScope(['AVENIDA CORIFEU DE AZEVEDO MARQUES'], ['Lapa']) },
    })
    expect(otherNeighborhood.evidenceOrigin).toBe('previsao')
    expect(otherNeighborhood.flooding.locatedPoints[0]?.location).toMatchObject({
      quality: 'aproximada',
      effect: 'tecnica',
    })

    // Intransitável no bairro do local, mas sem posição: ATENÇÃO, nunca CRÍTICO (DEC-11 revista).
    const onSceneStreet = await service.execute({
      ...coordinates,
      scene: { occurrenceScope: sceneScope(['AVENIDA CORIFEU DE AZEVEDO MARQUES'], ['Butantã']) },
    })
    expect(onSceneStreet.severityLevel).toBe(1)
    expect(onSceneStreet.evidenceOrigin).toBe('confirmado')
    expect(onSceneStreet.flooding.nearbyPoints).toEqual([])
    expect(onSceneStreet.flooding.locatedPoints[0]?.location).toMatchObject({
      quality: 'aproximada',
      distanceMeters: null,
      segmentIds: [],
      ceiling: 1,
      effect: 'atencao',
    })
  })

  it('simula por trecho na cena e recusa a simulação por trecho sem trechos (B-45)', async () => {
    const stubs = createStubProviders()
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      enableSimulationParams: true,
      nowFn: () => new Date('2026-11-23T18:00:00Z'),
      ...stubs,
    })
    const coordinates = { mode: 'coordinates' as const, lat: -23.5672, lon: -46.729 }
    const segment = (segmentId: string, overrides: Partial<SceneSegment>): SceneSegment => ({
      segmentId,
      streetName: 'Avenida Alvo',
      latitude: coordinates.lat,
      longitude: coordinates.lon,
      distanceMeters: 120,
      onTarget: true,
      floodDays5y: 4,
      visible: true,
      ...overrides,
    })
    const scope: SceneOccurrenceScope = {
      latitude: coordinates.lat,
      longitude: coordinates.lon,
      roadIndex: new PilotRoadIndex([]),
      neighborhoods: ['Butantã'],
      fallbackStreetNames: [],
      visibleSegmentIds: new Set(['alvo', 'vizinha', 'distante']),
      segmentFloodDays: new Map([['alvo', 4]]),
      sceneSegments: [
        segment('alvo', {}),
        segment('vizinha', { streetName: 'Rua Vizinha', onTarget: false, distanceMeters: 90, floodDays5y: 3 }),
        segment('distante', { streetName: 'Rua Distante', onTarget: false, distanceMeters: 1180, floodDays5y: 0 }),
      ],
    }
    const run = (simulate: SegmentSimulationMode) =>
      service.execute({ ...coordinates, simulate, scene: { occurrenceScope: scope } })

    const probableTarget = await run('probable-target')
    expect(probableTarget).toMatchObject({ severityLevel: 2, evidenceOrigin: 'provavel', simulated: true })
    expect(probableTarget.sceneDriver).toMatchObject({ kind: 'provavel', streetName: 'Avenida Alvo' })
    expect(probableTarget.flooding.probableSegments).toHaveLength(1)
    expect(probableTarget.flooding.locatedPoints).toEqual([])
    expect(probableTarget.reasons[0]).toBe('Simulação por trecho (probable-target): Avenida Alvo, a 120 m')

    const probableNeighbor = await run('probable-neighbor')
    expect(probableNeighbor).toMatchObject({ severityLevel: 2, evidenceOrigin: 'provavel' })
    expect(probableNeighbor.flooding.probableSegments[0]).toMatchObject({ segmentId: 'vizinha', onTarget: false })

    const impassable = await run('confirmed-impassable-target')
    expect(impassable).toMatchObject({ severityLevel: 3, evidenceOrigin: 'confirmado' })
    expect(impassable.flooding.nearbyPoints).toHaveLength(1)
    expect(impassable.flooding.probableSegments).toEqual([])

    const outside = await run('confirmed-neighbor-outside-radius')
    expect(outside).toMatchObject({ severityLevel: 1, evidenceOrigin: 'confirmado' })
    expect(outside.flooding.nearbyPoints).toEqual([])
    expect(outside.flooding.locatedPoints[0]?.location).toMatchObject({ distanceMeters: 1180, effect: 'atencao' })

    // B-25: provável na via alvo + intransitável visível fora do raio. A chuva decide o nível e o
    // motivo; a ocorrência sai em visibleOccurrence, sem mudar nada da decisão.
    const combined = await run('probable-target-with-outside-occurrence')
    expect(combined).toMatchObject({
      severityLevel: 2,
      evidenceOrigin: 'provavel',
      sceneDriver: { kind: 'provavel', streetName: 'Avenida Alvo', onTarget: true },
      visibleOccurrence: { streetName: 'Rua Distante', distanceMeters: 1180, passable: false, withinRadius: false },
    })
    expect(probableTarget.visibleOccurrence).toBeNull()

    // Cobertura: sem trechos no índice da cena, mas com histórico do piloto.
    expect(impassable.coverage).toMatchObject({ prepared: false, pilotHistory: true })

    // Região e coordenada sem ponto preparado não têm trechos: 400.
    await expect(
      service.execute({ mode: 'region', regionId: 'centro-se', simulate: 'probable-target' }),
    ).rejects.toThrow(BadRequestError)
    await expect(service.execute({ ...coordinates, simulate: 'probable-target' })).rejects.toThrow(
      BadRequestError,
    )
  })

  it('coordenada perto de um ponto preparado usa a área dele; sem ponto, segue só com modelo e observação (B-45)', async () => {
    const stubs = createStubProviders()
    const coordinates = { mode: 'coordinates' as const, lat: -23.5672, lon: -46.729 }
    const scope: SceneOccurrenceScope = {
      latitude: coordinates.lat,
      longitude: coordinates.lon,
      roadIndex: new PilotRoadIndex([]),
      neighborhoods: ['Butantã'],
      fallbackStreetNames: ['AVENIDA CORIFEU DE AZEVEDO MARQUES'],
      visibleSegmentIds: new Set(),
      segmentFloodDays: new Map([['alvo', 3]]),
    }
    const preparedPointScope = vi.fn(async () => scope)
    const withPoint = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date('2026-11-23T18:00:00Z'),
      preparedPointScope,
      ...stubs,
    })
    const near = await withPoint.execute(coordinates)
    expect(preparedPointScope).toHaveBeenCalledWith(coordinates.lat, coordinates.lon, undefined)
    expect(near.flooding.locatedPoints[0]?.location).toMatchObject({ quality: 'aproximada', effect: 'atencao' })
    expect(near.evidenceOrigin).toBe('confirmado')
    expect(near.coverage.pilotHistory).toBe(true)

    const failing = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date('2026-11-23T18:00:00Z'),
      preparedPointScope: async () => {
        throw new Error('sqlite indisponível')
      },
      ...stubs,
    })
    const degraded = await failing.execute(coordinates)
    expect(degraded.flooding.locatedPoints).toEqual([])
    expect(degraded.coverage).toEqual({
      prepared: false,
      pilotHistory: false,
      stationWithinRadius: true,
      cemadenWithinRadius: false,
    })
  })

  it('anota os avisos INMET e mantém Perigo Potencial fora do nível', async () => {
    const stubs = createStubProviders()
    vi.mocked(stubs.forecastProvider.getHourlyForecast).mockResolvedValueOnce({
      provider: 'open-meteo',
      gridLatitude: -23.58,
      gridLongitude: -46.75,
      timezone: 'America/Sao_Paulo',
      current: null,
      maxRainProbabilityNext2hPercent: 5,
      expectedRainNext2hMm: 0,
      peakRainIntensityNext2hMmPerHour: 0,
      maxRainProbabilityNext6hPercent: 5,
      expectedRainNext6hMm: 0,
      hourly: [],
    })
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      nowFn: () => new Date('2026-11-23T18:00:00Z'),
      ...stubs,
    })

    const decision = await service.execute({ mode: 'coordinates', lat: -23.5672, lon: -46.729 })
    expect(decision.officialAlerts[0]).toMatchObject({
      inEffect: true,
      rainRelated: true,
      countsForRisk: true,
    })
    expect(decision.severityLevel).toBe(0)
  })

  it('usa a observação local da rotina de evidências só em tempo real (B-46/B-47)', async () => {
    const stubs = createStubProviders()
    const observation = {
      stationId: '1000842',
      stationName: 'Butantã',
      network: 'cge' as const,
      distanceMeters: 900,
      intensityMmPerHour: 30,
      effectiveMmPerHour: 30,
      quarantined: false,
      stableLevel: 1 as const,
      readAt: '2026-11-23T15:00:00-03:00',
    }
    let nowMs = Date.parse('2026-11-23T18:00:00Z')
    const service = new GetLocationAlertService({
      regionRepository: new InMemoryRegionRepository(),
      cache: new MemoryCache(),
      enableSimulationParams: true,
      nowFn: () => new Date(nowMs),
      cityEvidence: { getLocalObservation: () => observation, hasActiveCemadenWithin: () => true },
      ...stubs,
    })
    const coordinates = { mode: 'coordinates' as const, lat: -23.5672, lon: -46.729 }

    const observationOnly = await service.execute(coordinates)
    expect(observationOnly.flooding.stationObservation).toEqual(observation)
    // Posto do CEMADEN com leitura recente no raio entra na cobertura (PR 4E).
    expect(observationOnly.coverage.cemadenWithinRadius).toBe(true)
    expect(observationOnly).toMatchObject({ severityLevel: 1, evidenceOrigin: 'observacao' })

    nowMs += 10 * 60_000 // previsão forte confirmada: modelo + observação local
    const corroborated = await service.execute(coordinates)
    expect(corroborated).toMatchObject({ severityLevel: 2, evidenceOrigin: 'observacao' })

    const historical = await service.execute({ ...coordinates, date: '2025-01-24', time: '20:00' })
    expect(historical.flooding.stationObservation).toBeNull()
  })
})
