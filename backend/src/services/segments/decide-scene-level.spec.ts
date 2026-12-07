import { describe, expect, it } from 'vitest'
import type { FloodingPoint } from '../../providers/flooding-monitor-provider.js'
import type { ProbableSegment, SceneSignals, SeverityLevel } from '../alerts/alert-types.js'
import { decideSceneLevel, type SceneOccurrence } from './decide-scene-level.js'

const NONE: SceneSignals = { model: false, localObservation: false }
const MODEL: SceneSignals = { model: true, localObservation: false }
const OBSERVATION: SceneSignals = { model: false, localObservation: true }
const BOTH: SceneSignals = { model: true, localObservation: true }

function occurrence(
  street: string,
  options: Partial<Omit<SceneOccurrence, 'point'>> & { passable?: boolean; active?: boolean } = {},
): SceneOccurrence {
  const passable = options.passable ?? true
  const active = options.active ?? true
  const point: FloodingPoint = {
    zone: 'Zona Leste',
    neighborhood: 'Mooca',
    street,
    direction: 'AMBOS',
    reference: null,
    timeWindow: 'Desde 15:38',
    status: `${active ? 'ativo' : 'inativo'}-${passable ? 'transitavel' : 'intransitavel'}`,
    active,
    passable,
  }
  return {
    point,
    effect: options.effect ?? 'eleva',
    ceiling: options.ceiling ?? (passable ? 2 : 3),
    quality: options.quality === undefined ? 'trecho' : options.quality,
    distanceMeters: options.distanceMeters === undefined ? 100 : options.distanceMeters,
    segmentIds: options.segmentIds ?? [],
  }
}

function level(signals: SceneSignals, occurrences: SceneOccurrence[] = []): SeverityLevel {
  return decideSceneLevel({ signals, occurrences }).level
}

describe('decideSceneLevel — matriz do docs/11 §3 (DEC-11)', () => {
  it('nenhum sinal nem ocorrência: NORMAL', () => {
    const decision = decideSceneLevel({ signals: NONE, occurrences: [] })
    expect(decision).toMatchObject({ level: 0, origin: null, driver: { kind: 'sem_risco' } })
  })

  it('só modelo: ATENÇÃO por previsão', () => {
    expect(decideSceneLevel({ signals: MODEL, occurrences: [] })).toMatchObject({
      level: 1,
      origin: 'previsao',
      driver: { kind: 'previsao', streetName: null },
    })
  })

  it('só observação local: ATENÇÃO, chuva agora', () => {
    expect(decideSceneLevel({ signals: OBSERVATION, occurrences: [] })).toMatchObject({
      level: 1,
      origin: 'observacao',
      driver: { kind: 'chuva_agora' },
    })
  })

  it('modelo + observação local: ALERTA de chuva intensa', () => {
    expect(decideSceneLevel({ signals: BOTH, occurrences: [] })).toMatchObject({
      level: 2,
      origin: 'observacao',
      driver: { kind: 'chuva_intensa' },
    })
  })

  it('no trecho fora do raio, visível: ATENÇÃO, nunca mais, mesmo intransitável', () => {
    const outside = occurrence('AV ALCANTARA MACHADO', {
      effect: 'atencao',
      ceiling: 1,
      passable: false,
      distanceMeters: 1109.4,
    })
    expect(level(NONE, [outside])).toBe(1)
    expect(level(MODEL, [outside])).toBe(1)
    expect(decideSceneLevel({ signals: MODEL, occurrences: [outside] })).toMatchObject({
      origin: 'confirmado',
      driver: {
        kind: 'ocorrencia_fora_do_raio',
        streetName: 'AV ALCANTARA MACHADO',
        locationQuality: 'trecho',
        distanceMeters: 1109,
        startedAt: '15:38',
        passable: false,
      },
    })
  })

  it('ocorrência que só garante ATENÇÃO não rebaixa um ALERTA de chuva intensa', () => {
    const outside = occurrence('AV X', { effect: 'atencao', ceiling: 1, distanceMeters: 900 })
    expect(decideSceneLevel({ signals: BOTH, occurrences: [outside] })).toMatchObject({
      level: 2,
      driver: { kind: 'chuva_intensa' },
    })
  })

  it('aproximada no bairro: ATENÇÃO, sem distância', () => {
    const approximate = occurrence('TN MAX FEFFER', {
      effect: 'atencao',
      ceiling: 1,
      passable: false,
      quality: 'aproximada',
      distanceMeters: null,
    })
    expect(decideSceneLevel({ signals: NONE, occurrences: [approximate] })).toMatchObject({
      level: 1,
      driver: { kind: 'ocorrencia_aproximada', distanceMeters: null, neighborhood: 'Mooca' },
    })
  })

  it('confirmado no trecho a até o raio: ALERTA transitável, CRÍTICO intransitável', () => {
    expect(level(NONE, [occurrence('R A', { passable: true })])).toBe(2)
    expect(level(NONE, [occurrence('R A', { passable: false })])).toBe(3)
    expect(decideSceneLevel({ signals: NONE, occurrences: [occurrence('R A', { passable: false })] }).driver).toMatchObject({
      kind: 'ocorrencia',
      streetName: 'R A',
    })
  })

  it('o teto por localização limita o grau', () => {
    expect(level(NONE, [occurrence('R A', { passable: false, ceiling: 2 })])).toBe(2)
  })

  it('técnica e inativa não mudam nada', () => {
    expect(level(NONE, [occurrence('R A', { effect: 'tecnica', ceiling: 0, passable: false })])).toBe(0)
    expect(level(NONE, [occurrence('R A', { active: false, passable: false })])).toBe(0)
  })
})

describe('decideSceneLevel — via citada (DEC-14)', () => {
  it('cita a do tipo que decide (intransitável), não a transitável mais próxima', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('R PERTO', { passable: true, distanceMeters: 20 }),
        occurrence('R LONGE', { passable: false, distanceMeters: 250 }),
      ],
    })
    expect(decision.driver).toMatchObject({ streetName: 'R LONGE', otherStreetsCount: 0 })
  })

  it('corredor alvo antes da distância', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('R VIZINHA', { distanceMeters: 30, segmentIds: ['9:0'] }),
        occurrence('AV ALVO', { distanceMeters: 250, segmentIds: ['1:2'] }),
      ],
      context: { targetSegmentIds: new Set(['1:2']) },
    })
    expect(decision.driver.streetName).toBe('AV ALVO')
  })

  it('aproximada no corredor alvo pelo nome', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('R OUTRA', { effect: 'atencao', ceiling: 1, quality: 'aproximada', distanceMeters: null }),
        occurrence('AV RADIAL LESTE', { effect: 'atencao', ceiling: 1, quality: 'aproximada', distanceMeters: null }),
      ],
      context: { targetStreetNames: ['Avenida Radial Leste'] },
    })
    expect(decision.driver.streetName).toBe('AV RADIAL LESTE')
  })

  it('mesma distância: mais dias com alagamento em 5 anos', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('R POUCO', { distanceMeters: 100, segmentIds: ['1:0'] }),
        occurrence('R MUITO', { distanceMeters: 100, segmentIds: ['2:0'] }),
      ],
      context: { segmentFloodDays: new Map([['1:0', 1], ['2:0', 12]]) },
    })
    expect(decision.driver.streetName).toBe('R MUITO')
  })

  it('conta vias distintas, não trechos', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('AV X', { distanceMeters: 50 }),
        occurrence('AV X', { distanceMeters: 80 }),
        occurrence('Avenida X', { distanceMeters: 90 }),
        occurrence('R Y', { distanceMeters: 120 }),
        occurrence('R Z', { distanceMeters: 150 }),
      ],
    })
    expect(decision.driver).toMatchObject({ streetName: 'AV X', otherStreetsCount: 2 })
  })

  it('prefere a ocorrência no trecho à aproximada entre as que só garantem ATENÇÃO', () => {
    const decision = decideSceneLevel({
      signals: NONE,
      occurrences: [
        occurrence('R APROX', { effect: 'atencao', ceiling: 1, quality: 'aproximada', distanceMeters: null }),
        occurrence('R TRECHO', { effect: 'atencao', ceiling: 1, distanceMeters: 1200 }),
      ],
    })
    expect(decision.driver).toMatchObject({ kind: 'ocorrencia_fora_do_raio', streetName: 'R TRECHO', otherStreetsCount: 0 })
  })
})

function probable(streetName: string, overrides: Partial<ProbableSegment> = {}): ProbableSegment {
  return {
    segmentId: `${streetName}:0`,
    streetName,
    distanceMeters: 150,
    withinRadius: true,
    onTarget: false,
    floodDays5y: 4,
    stationId: 'A',
    ...overrides,
  }
}

describe('decideSceneLevel — provável (B-23)', () => {
  it('provável a até o raio: ALERTA com origem e motivo provável', () => {
    const decision = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [],
      probableSegments: [probable('R. GUAICURUS')],
    })
    expect(decision).toMatchObject({
      level: 2,
      origin: 'provavel',
      driver: { kind: 'provavel', streetName: 'R. GUAICURUS', otherStreetsCount: 0, startedAt: null },
    })
  })

  it('provável só fora do raio não soma nada à observação local (ATENÇÃO)', () => {
    const decision = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [],
      probableSegments: [probable('R. LONGE', { withinRadius: false, distanceMeters: 900 })],
    })
    expect(decision).toMatchObject({ level: 1, origin: 'observacao', driver: { kind: 'chuva_agora' } })
  })

  it('provável no lugar da chuva intensa genérica, no mesmo ALERTA', () => {
    const decision = decideSceneLevel({ signals: BOTH, occurrences: [], probableSegments: [probable('R. A')] })
    expect(decision).toMatchObject({ level: 2, origin: 'provavel', driver: { kind: 'provavel' } })
  })

  it('cita a via alvo, depois a mais próxima, depois a de mais dias; conta vias distintas', () => {
    const decision = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [],
      probableSegments: [
        probable('R. PERTO', { distanceMeters: 40 }),
        probable('AV ALVO', { distanceMeters: 250, onTarget: true }),
        probable('AV ALVO', { segmentId: 'AV ALVO:1', distanceMeters: 260, onTarget: true }),
        probable('R. HISTORICO', { distanceMeters: 40, floodDays5y: 12 }),
      ],
    })
    expect(decision.driver).toMatchObject({ streetName: 'AV ALVO', otherStreetsCount: 2 })

    const nearest = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [],
      probableSegments: [
        probable('R. PERTO', { distanceMeters: 40 }),
        probable('R. HISTORICO', { distanceMeters: 40, floodDays5y: 12 }),
      ],
    })
    expect(nearest.driver.streetName).toBe('R. HISTORICO')
  })

  it('com confirmado no mesmo nível ou acima, o confirmado manda no título e na via', () => {
    const passable = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [occurrence('AV CONFIRMADA')],
      probableSegments: [probable('R. GUAICURUS')],
    })
    expect(passable).toMatchObject({
      level: 2,
      origin: 'confirmado',
      driver: { kind: 'ocorrencia', streetName: 'AV CONFIRMADA' },
    })
    const impassable = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [occurrence('AV CONFIRMADA', { passable: false })],
      probableSegments: [probable('R. GUAICURUS')],
    })
    expect(impassable).toMatchObject({ level: 3, origin: 'confirmado' })
  })

  it('confirmado que só garante ATENÇÃO não segura o provável', () => {
    const decision = decideSceneLevel({
      signals: OBSERVATION,
      occurrences: [occurrence('AV LONGE', { effect: 'atencao', ceiling: 1, distanceMeters: 1200 })],
      probableSegments: [probable('R. GUAICURUS')],
    })
    expect(decision).toMatchObject({ level: 2, origin: 'provavel', driver: { kind: 'provavel' } })
  })
})
