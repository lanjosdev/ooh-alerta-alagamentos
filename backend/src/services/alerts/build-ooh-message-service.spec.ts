import { describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type { EvidenceOrigin, RiskEvaluation, SeverityLevel } from './alert-types.js'
import { BuildOohMessageService } from './build-ooh-message-service.js'
import { signalSceneDriver } from '../segments/decide-scene-level.js'

const sampleForecast: RegionForecast = {
  provider: 'open-meteo',
  gridLatitude: -23.56,
  gridLongitude: -46.72,
  timezone: 'America/Sao_Paulo',
  current: null,
  maxRainProbabilityNext2hPercent: 85,
  expectedRainNext2hMm: 18,
  peakRainIntensityNext2hMmPerHour: 12,
  maxRainProbabilityNext6hPercent: 85,
  expectedRainNext6hMm: 25,
  hourly: [],
}

describe('BuildOohMessageService', () => {
  const service = new BuildOohMessageService()

  it('cita região, probabilidade % e no máximo 2 vias ativas priorizando intransitáveis', () => {
    const points: FloodingPoint[] = [
      {
        zone: 'Zona Oeste',
        neighborhood: 'Pinheiros',
        street: 'RUA TEODORO SAMPAIO',
        direction: 'AMBOS',
        reference: null,
        timeWindow: 'Desde 16:00',
        status: 'ativo-transitavel',
        active: true,
        passable: true,
      },
      {
        zone: 'Zona Oeste',
        neighborhood: 'Butantã',
        street: 'AV CORIFEU DE AZEVEDO MARQUES',
        direction: 'BAIRRO/CENTRO',
        reference: 'N 1200',
        timeWindow: 'Desde 16:10',
        status: 'ativo-intransitavel',
        active: true,
        passable: false,
      },
      {
        zone: 'Zona Oeste',
        neighborhood: 'Lapa',
        street: 'AV MARGINAL TIETE',
        direction: 'LESTE/OESTE',
        reference: 'PTE PIQUERI',
        timeWindow: 'Desde 16:15',
        status: 'ativo-intransitavel',
        active: true,
        passable: false,
      },
    ]

    const display = service.execute({
      locationName: 'Butantã',
      zone: 'Zona Oeste',
      evaluation: {
        severityLevel: 3,
        severityLabel: 'CRITICO',
        triggerOverride: true,
        riskScore: 95,
        simulated: false,
        reasons: ['Alagamento ativo'],
        evidenceOrigin: 'confirmado',
        sceneDriver: signalSceneDriver('ocorrencia'),
        visibleOccurrence: null,
        signals: { model: false, localObservation: false },
      },
      forecast: sampleForecast,
      nearbyOccurrences: points,
      officialAlerts: [],
    })

    expect(display.headline).toContain('INTRANSITÁVEL')
    expect(display.headline).toContain('Butantã')
    expect(display.message).toContain('rotas alternativas')
    expect(display.message).toContain('AV CORIFEU DE AZEVEDO MARQUES')
    expect(display.message).toContain('AV MARGINAL TIETE')
    expect(display.message).not.toContain('RUA TEODORO SAMPAIO')
    expect(display.subtext).toContain('Zona Oeste')
    expect(display.subtext).toContain('95/100')
  })

  it('gera mensagem adequada para cenário normal e cenário simulado sem previsão', () => {
    const normal = service.execute({
      locationName: 'Vila Mariana',
      zone: 'Zona Sul',
      evaluation: {
        severityLevel: 0,
        severityLabel: 'NORMAL',
        triggerOverride: false,
        riskScore: 10,
        simulated: false,
        reasons: ['Normal'],
        evidenceOrigin: null,
        sceneDriver: signalSceneDriver('sem_risco'),
        visibleOccurrence: null,
        signals: { model: false, localObservation: false },
      },
      forecast: sampleForecast,
      nearbyOccurrences: [],
      officialAlerts: [],
    })

    expect(normal.headline).toContain('TEMPO ESTÁVEL')
    expect(normal.message).toContain('85%')

    const simulated = service.execute({
      locationName: 'Campinas',
      zone: null,
      evaluation: {
        severityLevel: 2,
        severityLabel: 'ALERTA',
        triggerOverride: true,
        riskScore: 75,
        simulated: true,
        reasons: ['Simulação'],
        evidenceOrigin: 'confirmado',
        sceneDriver: signalSceneDriver('ocorrencia'),
        visibleOccurrence: null,
        signals: { model: false, localObservation: false },
      },
      forecast: null,
      nearbyOccurrences: [],
      officialAlerts: [],
    })

    expect(simulated.headline).toContain('Campinas')
    expect(simulated.subtext).toContain('SIMULAÇÃO')
  })

  it('usa escala de horas e linguagem proporcional ao nível e à origem (B-04)', () => {
    const labels = { 0: 'NORMAL', 1: 'ATENCAO', 2: 'ALERTA', 3: 'CRITICO' } as const
    const evaluation = (level: SeverityLevel, origin: EvidenceOrigin | null): RiskEvaluation => ({
      severityLevel: level,
      severityLabel: labels[level],
      triggerOverride: level >= 1,
      riskScore: 50,
      simulated: false,
      reasons: [],
      evidenceOrigin: origin,
      sceneDriver: signalSceneDriver('sem_risco'),
      visibleOccurrence: null,
      signals: { model: false, localObservation: false },
    })
    const occurrence: FloodingPoint = {
      zone: 'Zona Sul',
      neighborhood: 'Brooklin',
      street: 'AV ROBERTO MARINHO',
      direction: null,
      reference: null,
      timeWindow: 'Desde 16:00',
      status: 'ativo-transitavel',
      active: true,
      passable: true,
    }
    const inmet = {
      id: '1',
      code: 'urn:1',
      title: 'Tempestade',
      severity: 'Perigo Potencial',
      severityRank: 1 as const,
      colorHex: '#FFFE00',
      startsAt: '2026-11-23 09:30',
      endsAt: '2026-11-23 23:59',
      risks: [],
      instructions: [],
      matchedBy: ['ibge' as const],
      inEffect: true,
      rainRelated: true,
      countsForRisk: true,
    }
    const render = (level: SeverityLevel, origin: EvidenceOrigin | null, withOccurrence = false) =>
      service.execute({
        locationName: 'Brooklin',
        zone: 'Zona Sul',
        evaluation: evaluation(level, origin),
        forecast: sampleForecast,
        nearbyOccurrences: withOccurrence ? [occurrence] : [],
        officialAlerts: [inmet],
      })

    const cases = [
      render(0, null),
      render(1, 'previsao'),
      render(1, 'observacao'),
      render(2, 'observacao'),
      render(2, 'confirmado', true),
      render(3, 'confirmado', true),
    ]
    for (const display of cases) {
      const text = `${display.headline} ${display.message}`
      expect(text).not.toMatch(/\b\d+\s*h\b|\bminutos?\b|\b\d+\s*min\b/i)
    }

    const attentionByForecast = cases[1]
    expect(attentionByForecast.headline).toContain('CHUVA FORTE')
    expect(attentionByForecast.message).toContain('nas próximas horas')
    expect(attentionByForecast.message).toContain('Aviso INMET de Tempestade')
    expect(cases[2].headline).toContain('CHUVA FORTE AGORA')
    for (const attention of [cases[1], cases[2]]) {
      expect(`${attention.headline} ${attention.message}`.toLowerCase()).not.toContain('alag')
    }

    expect(cases[3].headline).toContain('CHUVA INTENSA')
    expect(cases[3].message.toLowerCase()).not.toContain('alag')
    expect(cases[4].message).toContain('Alagamento registrado pelo CGE em AV ROBERTO MARINHO')
    expect(cases[5].message).toContain('AV ROBERTO MARINHO')
  })
})
