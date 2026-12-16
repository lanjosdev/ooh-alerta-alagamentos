import { describe, expect, it } from 'vitest'
import type { SceneDriver } from './alert-types.js'
import { buildOccurrenceAttentionText, formatDistanceKm } from './scene-driver-text.js'

function driver(overrides: Partial<SceneDriver>): SceneDriver {
  return {
    kind: 'ocorrencia_fora_do_raio',
    streetName: 'AV ALCANTARA MACHADO',
    otherStreetsCount: 0,
    locationQuality: 'trecho',
    distanceMeters: 1180,
    neighborhood: 'Mooca',
    startedAt: '15:38',
    passable: true,
    onTarget: false,
    withinRadius: false,
    ...overrides,
  }
}

describe('formatDistanceKm', () => {
  it('uma casa decimal, com vírgula', () => {
    expect(formatDistanceKm(1180)).toBe('1,2')
    expect(formatDistanceKm(883)).toBe('0,9')
    expect(formatDistanceKm(2000)).toBe('2,0')
  })
})

describe('buildOccurrenceAttentionText (B-20, docs/11 §4)', () => {
  it('fora do raio: "ALAGAMENTO A 1,2 KM", desde quando, previsão separada', () => {
    const text = buildOccurrenceAttentionText(driver({}), { model: true, localObservation: false })
    expect(text).toEqual({
      headline: 'ALAGAMENTO A 1,2 KM',
      riskWindowLabel: 'Alagamento registrado pelo CGE',
      message:
        'Alagamento na AV ALCANTARA MACHADO (CGE, desde 15:38). Previsão de chuva forte nas próximas horas.',
    })
    expect(text?.message).not.toMatch(/até/)
  })

  it('fora do raio sem previsão: nunca "nas próximas horas"', () => {
    const text = buildOccurrenceAttentionText(driver({}), { model: false, localObservation: false })
    expect(text?.message).toBe('Alagamento na AV ALCANTARA MACHADO (CGE, desde 15:38).')
    expect(text?.message).not.toMatch(/próximas horas/)
  })

  it('aproximada: via e bairro, nenhum número de distância', () => {
    const text = buildOccurrenceAttentionText(
      driver({ kind: 'ocorrencia_aproximada', streetName: 'TN MAX FEFFER', neighborhood: 'Pinheiros', distanceMeters: null, locationQuality: 'aproximada' }),
      { model: false, localObservation: false },
    )
    expect(text).toMatchObject({
      headline: 'ALAGAMENTO REGISTRADO',
      message: 'Alagamento na TN MAX FEFFER, região de Pinheiros (CGE, desde 15:38).',
    })
    expect(`${text?.headline} ${text?.message}`).not.toMatch(/\bKM\b|\bkm\b|\d+ ?m\b/)
  })

  it('conta vias: "e outra via" / "e outras N vias"', () => {
    const one = buildOccurrenceAttentionText(driver({ otherStreetsCount: 1 }), { model: false, localObservation: false })
    const many = buildOccurrenceAttentionText(driver({ otherStreetsCount: 3 }), { model: false, localObservation: false })
    expect(one?.message).toBe('Alagamento na AV ALCANTARA MACHADO e outra via (CGE, desde 15:38).')
    expect(many?.message).toBe('Alagamento na AV ALCANTARA MACHADO e outras 3 vias (CGE, desde 15:38).')
  })

  it('sem horário de início, só a fonte', () => {
    const text = buildOccurrenceAttentionText(driver({ startedAt: null }), { model: false, localObservation: false })
    expect(text?.message).toBe('Alagamento na AV ALCANTARA MACHADO (CGE).')
  })

  it('outros motivos seguem nos textos atuais', () => {
    expect(buildOccurrenceAttentionText(driver({ kind: 'previsao', streetName: null }), { model: true, localObservation: false })).toBeNull()
    expect(buildOccurrenceAttentionText(driver({ kind: 'ocorrencia' }), { model: false, localObservation: false })).toBeNull()
  })
})

describe('buildOccurrenceAttentionText — provável (B-23)', () => {
  const probable = (otherStreetsCount: number) =>
    driver({
      kind: 'provavel',
      streetName: 'R. GUAICURUS',
      otherStreetsCount,
      distanceMeters: 120,
      neighborhood: null,
      startedAt: null,
      passable: null,
    })

  it('"CHUVA INTENSA AGORA", nunca "ALAGAMENTO" e nunca "nas próximas horas"', () => {
    const text = buildOccurrenceAttentionText(probable(0), { model: true, localObservation: true })
    expect(text).toEqual({
      headline: 'CHUVA INTENSA AGORA',
      riskWindowLabel: 'Chuva intensa agora',
      message: 'R. GUAICURUS costuma alagar: evite.',
    })
    expect(`${text?.headline} ${text?.message}`).not.toMatch(/alagamento|próximas horas/i)
  })

  it('1 via + "e outras N vias costumam alagar"', () => {
    expect(buildOccurrenceAttentionText(probable(1), { model: false, localObservation: true })?.message).toBe(
      'R. GUAICURUS e outra via costumam alagar: evite.',
    )
    expect(buildOccurrenceAttentionText(probable(2), { model: false, localObservation: true })?.message).toBe(
      'R. GUAICURUS e outras 2 vias costumam alagar: evite.',
    )
  })
})
