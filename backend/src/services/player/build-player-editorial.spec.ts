import { describe, expect, it } from 'vitest'
import type { OohAlertDecision, SourceExecutionStatus } from '../alerts/alert-types.js'
import { buildPlayerEditorial } from './build-player-editorial.js'
import { signalSceneDriver } from '../segments/decide-scene-level.js'

function okStatus(provider: string): SourceExecutionStatus {
  return {
    provider,
    status: 'ok',
    cached: false,
    stale: false,
    fetchedAt: '2026-11-25T15:00:00.000Z',
    error: null,
  }
}

function makeDecision(overrides: Partial<OohAlertDecision>): OohAlertDecision {
  return {
    evaluatedAt: '2026-11-25T15:00:00.000Z',
    temporal: {
      mode: 'realtime',
      date: null,
      time: null,
      resolvedTime: null,
      referenceAt: '2026-11-25T12:00:00-03:00',
    },
    location: {
      id: 'coord:-23.6217,-46.6869',
      name: 'São Paulo — próximo a Santo Amaro',
      city: 'São Paulo',
      state: 'SP',
      ibgeCode: '3550308',
      zone: 'Zona Sul',
      latitude: -23.6217,
      longitude: -46.6869,
      cgeStationId: '1000852',
      cgeStationName: 'Santo Amaro',
      historicalRiskWeight: 0.85,
    },
    triggerOverride: false,
    evidenceOrigin: null,
    sceneDriver: signalSceneDriver('sem_risco'),
    visibleOccurrence: null,
    signals: { model: false, localObservation: false },
    severityLevel: 0,
    severityLabel: 'NORMAL',
    riskScore: 10,
    simulated: false,
    reasons: [],
    display: {
      headline: 'TEMPO ESTÁVEL',
      message: 'Sem alertas',
      subtext: 'Normal',
    },
    forecast: {
      provider: 'open-meteo',
      gridLatitude: -23.62,
      gridLongitude: -46.69,
      timezone: 'America/Sao_Paulo',
      current: null,
      maxRainProbabilityNext2hPercent: 20,
      expectedRainNext2hMm: 0,
      peakRainIntensityNext2hMmPerHour: 0,
      maxRainProbabilityNext6hPercent: 20,
      expectedRainNext6hMm: 0,
      hourly: [],
    },
    officialAlerts: [],
    flooding: {
      cgeDate: null,
      activeInZoneCount: 0,
      impassableInZoneCount: 0,
      passableInZoneCount: 0,
      pointsInZone: [],
      nearbyPoints: [],
      locatedPoints: [],
      probableSegments: [],
      nearbyActiveCount: 0,
      nearbyImpassableCount: 0,
      stationRainfall: null,
      stationObservation: null,
    },
    coverage: { prepared: false, pilotHistory: false, stationWithinRadius: true, cemadenWithinRadius: false },
    sources: {
      forecast: okStatus('open-meteo'),
      officialAlerts: okStatus('inmet'),
      floodingMonitor: okStatus('cge-sp'),
    },
    ...overrides,
  }
}

describe('buildPlayerEditorial', () => {
  it('gera textos em PT-BR e selos para TEMPO REAL, REPLAY HISTÓRICO e SIMULAÇÃO', () => {
    const realtimeEditorial = buildPlayerEditorial({
      decision: makeDecision({ severityLevel: 0, severityLabel: 'NORMAL' }),
      corridorNameOverride: 'Av. Jornalista Roberto Marinho',
      hasGeoSampaData: true,
      sources: {
        forecast: okStatus('open-meteo'),
        officialAlerts: okStatus('inmet'),
        floodingMonitor: okStatus('cge-sp'),
        roadGeometry: okStatus('osm-curated-snapshot'),
        floodSusceptibility: okStatus('geosampa-wfs'),
      },
    })

    expect(realtimeEditorial).toEqual({
      headline: 'TRÂNSITO LIVRE • SEM ALAGAMENTOS',
      corridorName: 'Av. Jornalista Roberto Marinho',
      riskWindowLabel: 'Sem risco no momento',
      statusNote: 'Via sem risco no momento • Monitoramento ativo',
      sourcesLabel: 'Dados CGE-SP / INMET / Open-Meteo / GeoSampa',
      telemetryModeLabel: 'TEMPO REAL',
      telemetryStatusPill: 'ATUALIZADO AGORA',
    })

    const replayEditorial = buildPlayerEditorial({
      decision: makeDecision({
        severityLevel: 3,
        severityLabel: 'CRITICO',
        triggerOverride: true,
        temporal: {
          mode: 'historical',
          date: '2025-01-24',
          time: '20:30',
          resolvedTime: '20:30',
          referenceAt: '2025-01-24T20:30:00-03:00',
        },
        flooding: {
          cgeDate: '24/01/2025',
          activeInZoneCount: 2,
          impassableInZoneCount: 1,
          passableInZoneCount: 1,
          pointsInZone: [],
          nearbyPoints: [],
          locatedPoints: [],
          probableSegments: [],
          nearbyActiveCount: 0,
          nearbyImpassableCount: 0,
          stationRainfall: null,
          stationObservation: null,
        },
      }),
      corridorNameOverride: 'Marginal Pinheiros',
      hasGeoSampaData: false,
      sources: {
        forecast: okStatus('open-meteo-historical'),
        officialAlerts: { ...okStatus('inmet'), status: 'skipped' },
        floodingMonitor: okStatus('cge-sp'),
        roadGeometry: okStatus('osm-curated-snapshot'),
        floodSusceptibility: { ...okStatus('geosampa-wfs'), status: 'error' },
      },
    })

    expect(replayEditorial.headline).toBe('ALAGAMENTO INTRANSITÁVEL')
    expect(replayEditorial.telemetryModeLabel).toBe('REPLAY • 24/01/2025 20:30')
    expect(replayEditorial.telemetryStatusPill).toBe('REPLAY HISTÓRICO')
    expect(replayEditorial.sourcesLabel).toBe('Dados CGE-SP / Open-Meteo Histórico')

    const simEditorial = buildPlayerEditorial({
      decision: makeDecision({
        severityLevel: 2,
        severityLabel: 'ALERTA',
        simulated: true,
        temporal: {
          mode: 'simulated',
          date: null,
          time: null,
          resolvedTime: null,
          referenceAt: '2026-11-25T12:00:00-03:00',
        },
      }),
      hasGeoSampaData: true,
      sources: {
        forecast: okStatus('open-meteo'),
        officialAlerts: okStatus('inmet'),
        floodingMonitor: okStatus('cge-sp'),
        roadGeometry: okStatus('overpass'),
        floodSusceptibility: okStatus('geosampa-wfs'),
      },
    })

    expect(simEditorial.telemetryModeLabel).toBe('SIMULAÇÃO')
    expect(simEditorial.telemetryStatusPill).toBe('MODO SIMULADO')
  })

  it('textos em escala de horas e proporcionais ao nível e à origem (B-04)', () => {
    const sources = {
      forecast: okStatus('open-meteo'),
      officialAlerts: okStatus('inmet'),
      floodingMonitor: okStatus('cge-sp'),
      roadGeometry: okStatus('osm-curated-snapshot'),
      floodSusceptibility: okStatus('geosampa-wfs'),
    }
    const rainyForecast = {
      provider: 'open-meteo',
      gridLatitude: -23.62,
      gridLongitude: -46.69,
      timezone: 'America/Sao_Paulo',
      current: null,
      maxRainProbabilityNext2hPercent: 85,
      expectedRainNext2hMm: 12,
      peakRainIntensityNext2hMmPerHour: 10,
      maxRainProbabilityNext6hPercent: 90,
      expectedRainNext6hMm: 20,
      hourly: [],
    }
    const attention = buildPlayerEditorial({
      decision: makeDecision({
        severityLevel: 1,
        severityLabel: 'ATENCAO',
        evidenceOrigin: 'previsao',
        forecast: rainyForecast,
      }),
      hasGeoSampaData: true,
      sources,
    })
    expect(attention.headline).toBe('ATENÇÃO PARA CHUVA FORTE')
    expect(attention.statusNote).toContain('nas próximas horas (85% de chance)')
    expect(`${attention.headline} ${attention.riskWindowLabel} ${attention.statusNote}`).not.toMatch(
      /alag|\b\d+\s*h\b|\bminutos?\b/i,
    )

    const intenseRain = buildPlayerEditorial({
      decision: makeDecision({ severityLevel: 2, severityLabel: 'ALERTA', evidenceOrigin: 'observacao' }),
      hasGeoSampaData: true,
      sources,
    })
    expect(intenseRain.headline).toBe('ALERTA DE CHUVA INTENSA')
    expect(intenseRain.statusNote.toLowerCase()).not.toContain('alag')

    const confirmed = buildPlayerEditorial({
      decision: makeDecision({
        severityLevel: 2,
        severityLabel: 'ALERTA',
        evidenceOrigin: 'confirmado',
        flooding: {
          cgeDate: null,
          activeInZoneCount: 3,
          impassableInZoneCount: 0,
          passableInZoneCount: 3,
          pointsInZone: [],
          nearbyPoints: [
            {
              zone: 'Zona Sul',
              neighborhood: 'Santo Amaro',
              street: 'AV SANTO AMARO',
              direction: null,
              reference: null,
              timeWindow: 'Desde 16:00',
              status: 'ativo-transitavel',
              active: true,
              passable: true,
            },
          ],
          locatedPoints: [],
          probableSegments: [],
          nearbyActiveCount: 1,
          nearbyImpassableCount: 0,
          stationRainfall: null,
          stationObservation: null,
        },
      }),
      hasGeoSampaData: true,
      sources,
    })
    expect(confirmed.headline).toBe('ALAGAMENTO REGISTRADO')
    expect(confirmed.statusNote).toBe('Alagamento em AV SANTO AMARO. Redobre a atenção no corredor.')
  })

  it('sem vias carregadas, não afirma "sem alagamentos" e avisa nos demais níveis (B-10)', () => {
    const sources = {
      forecast: okStatus('open-meteo'),
      officialAlerts: okStatus('inmet'),
      floodingMonitor: okStatus('cge-sp'),
      roadGeometry: { ...okStatus('overpass'), status: 'error' as const, error: 'HTTP 504' },
      floodSusceptibility: okStatus('geosampa-wfs'),
    }
    const normal = buildPlayerEditorial({
      decision: makeDecision({ severityLevel: 0 }),
      hasGeoSampaData: false,
      roadDataUnavailable: true,
      sources,
    })
    expect(normal.headline).toBe('VIAS INDISPONÍVEIS NO MOMENTO')
    expect(normal.riskWindowLabel).toBe('Alagamentos nas vias não verificados')

    const attention = buildPlayerEditorial({
      decision: makeDecision({ severityLevel: 1 }),
      hasGeoSampaData: false,
      roadDataUnavailable: true,
      sources,
    })
    expect(attention.headline).toBe('ATENÇÃO PARA CHUVA FORTE')
    expect(attention.statusNote).toContain('Vias do local indisponíveis')
  })
})
