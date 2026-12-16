import { describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { RegionForecast } from '../../providers/forecast-provider.js'
import type {
  EvaluatedOfficialAlert,
  LiveOccurrenceLocation,
  LocatedFloodingPoint,
  StationObservation,
} from './alert-types.js'
import { EvidenceStabilityTracker } from '../evidence/evidence-stability-tracker.js'
import { EvaluateRiskService, type EvaluateRiskInput } from './evaluate-risk-service.js'

function makeForecast(overrides: Partial<RegionForecast> = {}): RegionForecast {
  return {
    provider: 'open-meteo',
    gridLatitude: -23.56,
    gridLongitude: -46.72,
    timezone: 'America/Sao_Paulo',
    current: null,
    maxRainProbabilityNext2hPercent: 10,
    expectedRainNext2hMm: 0,
    peakRainIntensityNext2hMmPerHour: 0,
    maxRainProbabilityNext6hPercent: 20,
    expectedRainNext6hMm: 0,
    hourly: [],
    ...overrides,
  }
}

function makeFloodingPoint(overrides: Partial<FloodingPoint> = {}): FloodingPoint {
  return {
    zone: 'Zona Oeste',
    neighborhood: 'Butantã',
    street: 'AV VITAL BRASIL',
    direction: 'AMBOS',
    reference: 'METRO',
    timeWindow: 'Desde 16:00',
    status: 'ativo-intransitavel',
    active: true,
    passable: false,
    ...overrides,
  }
}

function makeLocated(
  location: Partial<LiveOccurrenceLocation>,
  overrides: Partial<FloodingPoint> = {},
): LocatedFloodingPoint {
  return {
    ...makeFloodingPoint(overrides),
    location: {
      quality: 'trecho',
      distanceMeters: 80,
      segmentIds: ['1:0'],
      ceiling: 3,
      effect: 'eleva',
      validity: 'vigente',
      withinRadius:
        location.quality === 'aproximada' ? null : (location.distanceMeters ?? 80) <= 300,
      visible: true,
      position: null,
      bearingDegrees: null,
      ...location,
    },
  }
}

function makeOfficialAlert(
  rank: 1 | 2 | 3,
  overrides: Partial<EvaluatedOfficialAlert> = {},
): EvaluatedOfficialAlert {
  return {
    id: `alert-${rank}`,
    code: `code-${rank}`,
    title: 'Tempestade',
    severity: rank === 3 ? 'Grande Perigo' : rank === 2 ? 'Perigo' : 'Perigo Potencial',
    severityRank: rank,
    colorHex: '#FF9900',
    startsAt: '2026-11-23 12:00',
    endsAt: '2026-11-23 23:59',
    risks: ['Alagamentos'],
    instructions: ['Evite áreas de risco'],
    matchedBy: ['ibge'],
    inEffect: true,
    rainRelated: true,
    countsForRisk: true,
    ...overrides,
  }
}

function makeObservation(overrides: Partial<StationObservation> = {}): StationObservation {
  return {
    stationId: '1000842',
    stationName: 'Butantã',
    network: 'cge',
    distanceMeters: 1800,
    intensityMmPerHour: 24,
    effectiveMmPerHour: 24,
    quarantined: false,
    stableLevel: 1,
    readAt: '2026-11-23T15:00:00-03:00',
    ...overrides,
  }
}

function makeInput(overrides: Partial<EvaluateRiskInput> = {}): EvaluateRiskInput {
  return {
    forecast: null,
    officialAlerts: [],
    locatedOccurrences: [],
    stationObservation: null,
    historicalRiskWeight: 0.75,
    ...overrides,
  }
}

const STRONG_FORECAST = makeForecast({
  maxRainProbabilityNext2hPercent: 90,
  peakRainIntensityNext2hMmPerHour: 30,
})

describe('EvaluateRiskService (B-05, classes de evidência)', () => {
  const service = new EvaluateRiskService()

  it('fica em NORMAL sem evidência e ignora ocorrência próxima inativa', () => {
    const result = service.execute(
      makeInput({
        forecast: makeForecast({ maxRainProbabilityNext2hPercent: 40, peakRainIntensityNext2hMmPerHour: 2 }),
        locatedOccurrences: [
          makeLocated({}, { status: 'inativo-intransitavel', active: false, passable: false }),
        ],
        historicalRiskWeight: 0.8,
      }),
    )

    expect(result).toMatchObject({
      severityLevel: 0,
      severityLabel: 'NORMAL',
      triggerOverride: false,
      simulated: false,
      evidenceOrigin: null,
    })
    expect(result.riskScore).toBeGreaterThanOrEqual(0)
    expect(result.riskScore).toBeLessThanOrEqual(29)
  })

  it('modelo sozinho (previsão, INMET ou os dois juntos) nunca passa de ATENÇÃO', () => {
    const byForecast = service.execute(
      makeInput({
        forecast: makeForecast({ maxRainProbabilityNext2hPercent: 60, peakRainIntensityNext2hMmPerHour: 5 }),
      }),
    )
    expect(byForecast).toMatchObject({ severityLevel: 1, triggerOverride: true, evidenceOrigin: 'previsao' })
    expect(byForecast.riskScore).toBeGreaterThanOrEqual(30)
    expect(byForecast.riskScore).toBeLessThanOrEqual(59)

    const byHeavyForecast = service.execute(makeInput({ forecast: STRONG_FORECAST }))
    expect(byHeavyForecast.severityLevel).toBe(1)

    const byInmet = service.execute(makeInput({ officialAlerts: [makeOfficialAlert(3)] }))
    expect(byInmet).toMatchObject({ severityLevel: 1, evidenceOrigin: 'previsao' })

    const twoModels = service.execute(
      makeInput({ forecast: STRONG_FORECAST, officialAlerts: [makeOfficialAlert(3)] }),
    )
    expect(twoModels.severityLevel).toBe(1)
  })

  it('INMET em Perigo Potencial só reforça o texto e não eleva sozinho', () => {
    const result = service.execute(makeInput({ officialAlerts: [makeOfficialAlert(1)] }))
    expect(result.severityLevel).toBe(0)
    expect(result.reasons.join(' ')).toContain('Perigo Potencial')
  })

  it('ignora avisos INMET fora da vigência ou não relacionados a chuva (B-02, B-03)', () => {
    const result = service.execute(
      makeInput({
        officialAlerts: [
          makeOfficialAlert(2, { inEffect: false, countsForRisk: false }),
          makeOfficialAlert(3, { title: 'Baixa Umidade', rainRelated: false, countsForRisk: false }),
        ],
      }),
    )
    expect(result.severityLevel).toBe(0)
  })

  it('observação local sozinha fica em ATENÇÃO; com o modelo, sobe a ALERTA', () => {
    const observationOnly = service.execute(makeInput({ stationObservation: makeObservation() }))
    expect(observationOnly).toMatchObject({ severityLevel: 1, evidenceOrigin: 'observacao' })

    const corroborated = service.execute(
      makeInput({ forecast: STRONG_FORECAST, stationObservation: makeObservation() }),
    )
    expect(corroborated).toMatchObject({ severityLevel: 2, evidenceOrigin: 'observacao' })
    expect(corroborated.riskScore).toBeGreaterThanOrEqual(60)
    expect(corroborated.riskScore).toBeLessThanOrEqual(84)
  })

  it('observação em quarentena ou sem chuva forte estável não conta', () => {
    const quarantined = service.execute(
      makeInput({ forecast: STRONG_FORECAST, stationObservation: makeObservation({ quarantined: true }) }),
    )
    expect(quarantined.severityLevel).toBe(1)
    expect(quarantined.reasons.join(' ')).toContain('quarentena')

    const notStable = service.execute(
      makeInput({ forecast: STRONG_FORECAST, stationObservation: makeObservation({ stableLevel: 0 }) }),
    )
    expect(notStable).toMatchObject({ severityLevel: 1, evidenceOrigin: 'previsao' })
  })

  it('ocorrência próxima transitável leva a ALERTA e intransitável a CRÍTICO', () => {
    const passable = service.execute(
      makeInput({
        locatedOccurrences: [
          makeLocated({ ceiling: 2 }, { status: 'ativo-transitavel', active: true, passable: true }),
        ],
      }),
    )
    expect(passable).toMatchObject({ severityLevel: 2, evidenceOrigin: 'confirmado' })

    const impassable = service.execute(
      makeInput({ locatedOccurrences: [makeLocated({})], historicalRiskWeight: 0.9 }),
    )
    expect(impassable).toMatchObject({ severityLevel: 3, severityLabel: 'CRITICO', evidenceOrigin: 'confirmado' })
    expect(impassable.riskScore).toBeGreaterThanOrEqual(85)
  })

  it('dado estático (peso histórico) não muda o nível, só o score', () => {
    const low = service.execute(makeInput({ historicalRiskWeight: 0 }))
    const high = service.execute(makeInput({ historicalRiskWeight: 1 }))
    expect(low.severityLevel).toBe(0)
    expect(high.severityLevel).toBe(0)
    expect(high.riskScore).toBeGreaterThan(low.riskScore)
  })

  it('aplica a estabilidade por evidência aos modelos (B-06 v1)', () => {
    const tracker = new EvidenceStabilityTracker()
    const at = (minutes: number) => ({
      tracker,
      atMs: minutes * 60_000,
      forecastKey: 'forecast:-23.567:-46.729',
      inmetKey: 'inmet:ibge:3550308',
    })
    const strong = makeInput({ forecast: STRONG_FORECAST })
    const dry = makeInput({ forecast: makeForecast() })

    expect(service.execute({ ...strong, stability: at(0) }).severityLevel).toBe(0)
    expect(service.execute({ ...strong, stability: at(10) }).severityLevel).toBe(1)
    // histerese: a previsão some, mas a ATENÇÃO fica até 30 min
    const held = service.execute({ ...dry, stability: at(25) })
    expect(held.severityLevel).toBe(1)
    expect(held.reasons.join(' ')).toContain('histerese')
    expect(service.execute({ ...dry, stability: at(45) }).severityLevel).toBe(0)
  })

  it('suporta todos os modos de simulação com simulated=true', () => {
    expect(service.execute(makeInput({ simulate: 'normal' }))).toMatchObject({
      severityLevel: 0,
      severityLabel: 'NORMAL',
      triggerOverride: false,
      simulated: true,
      evidenceOrigin: null,
    })
    expect(service.execute(makeInput({ simulate: 'attention' }))).toMatchObject({
      severityLevel: 1,
      severityLabel: 'ATENCAO',
      triggerOverride: true,
      simulated: true,
    })
    expect(service.execute(makeInput({ simulate: 'alert' }))).toMatchObject({
      severityLevel: 2,
      severityLabel: 'ALERTA',
      triggerOverride: true,
      simulated: true,
      // sem ocorrência simulada, o ALERTA simulado não pode falar em alagamento
      evidenceOrigin: 'observacao',
    })
    expect(service.execute(makeInput({ simulate: 'critical' }))).toMatchObject({
      severityLevel: 3,
      severityLabel: 'CRITICO',
      triggerOverride: true,
      simulated: true,
    })
  })
})

describe('EvaluateRiskService com ocorrências localizadas (B-18/B-19, DEC-11)', () => {
  const service = new EvaluateRiskService()

  it('CRÍTICO só com intransitável no trecho a até o raio; transitável fica em ALERTA', () => {
    expect(service.execute(makeInput({ locatedOccurrences: [makeLocated({})] })).severityLevel).toBe(3)
    expect(
      service.execute(
        makeInput({
          locatedOccurrences: [
            makeLocated({ ceiling: 2 }, { passable: true, status: 'ativo-transitavel' }),
          ],
        }),
      ).severityLevel,
    ).toBe(2)
  })

  it('ATENÇÃO (fora do raio visível ou aproximada no bairro) nunca passa de ATENÇÃO, nem com intransitável', () => {
    const evaluation = service.execute(
      makeInput({
        locatedOccurrences: [
          makeLocated({ distanceMeters: 1_100, ceiling: 1, effect: 'atencao' }),
          makeLocated({ quality: 'aproximada', distanceMeters: null, segmentIds: [], ceiling: 1, effect: 'atencao' }),
        ],
      }),
    )
    expect(evaluation).toMatchObject({ severityLevel: 1, evidenceOrigin: 'confirmado' })
  })

  it('com modelo e observação (ALERTA), o confirmado só de ATENÇÃO não rebaixa nem troca a origem', () => {
    const evaluation = service.execute(
      makeInput({
        forecast: STRONG_FORECAST,
        stationObservation: makeObservation(),
        locatedOccurrences: [makeLocated({ distanceMeters: 1_100, ceiling: 1, effect: 'atencao' })],
      }),
    )
    expect(evaluation).toMatchObject({ severityLevel: 2, evidenceOrigin: 'observacao' })
  })

  it('aba técnica e ocorrência inativa não mudam o nível', () => {
    const evaluation = service.execute(
      makeInput({
        locatedOccurrences: [
          makeLocated({ quality: 'fora_do_piloto', distanceMeters: null, segmentIds: [], ceiling: 0, effect: 'tecnica' }),
          makeLocated({}, { active: false, status: 'inativo-intransitavel' }),
        ],
      }),
    )
    expect(evaluation).toMatchObject({ severityLevel: 0, evidenceOrigin: null })
  })
})
