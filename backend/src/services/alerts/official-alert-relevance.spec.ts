import { describe, expect, it } from 'vitest'
import type { OfficialWeatherAlert } from '../../providers/official-alerts-provider.js'
import { evaluateOfficialAlerts, isOfficialAlertInEffect } from './official-alert-relevance.js'

function makeAlert(overrides: Partial<OfficialWeatherAlert> = {}): OfficialWeatherAlert {
  return {
    id: '1',
    code: 'urn:1',
    title: 'Chuvas Intensas',
    severity: 'Perigo',
    severityRank: 2,
    colorHex: '#FF9900',
    startsAt: '2026-11-23 12:00',
    endsAt: '2026-11-23 23:59',
    risks: [],
    instructions: [],
    matchedBy: ['ibge'],
    ...overrides,
  }
}

// 23/11/2026 15:00 em São Paulo (-03:00)
const NOW = new Date('2026-11-23T18:00:00Z')

describe('isOfficialAlertInEffect (B-02)', () => {
  it('só conta dentro da janela inicio–fim, no horário de Brasília', () => {
    expect(isOfficialAlertInEffect(makeAlert(), NOW)).toBe(true)
    expect(isOfficialAlertInEffect(makeAlert({ startsAt: '2026-11-24 00:00', endsAt: '2026-11-24 23:59' }), NOW)).toBe(false)
    expect(isOfficialAlertInEffect(makeAlert({ startsAt: '2026-11-22 10:00', endsAt: '2026-11-23 08:00' }), NOW)).toBe(false)
    // limite exato: 15:00 local
    expect(isOfficialAlertInEffect(makeAlert({ startsAt: '2026-11-23 15:00' }), NOW)).toBe(true)
    expect(isOfficialAlertInEffect(makeAlert({ endsAt: '2026-11-23 14:59' }), NOW)).toBe(false)
  })

  it('não conta aviso sem início ou fim legível', () => {
    expect(isOfficialAlertInEffect(makeAlert({ startsAt: '' }), NOW)).toBe(false)
    expect(isOfficialAlertInEffect(makeAlert({ endsAt: 'amanhã' }), NOW)).toBe(false)
  })
})

describe('evaluateOfficialAlerts (B-02, B-03)', () => {
  it('anota vigência e pertinência; só chuva vigente conta para o risco', () => {
    const [rain, humidity, future, storm, wind] = evaluateOfficialAlerts(
      [
        makeAlert({ id: 'rain' }),
        makeAlert({ id: 'humidity', title: 'Baixa Umidade' }),
        makeAlert({ id: 'future', startsAt: '2026-11-24 00:00', endsAt: '2026-11-24 23:59' }),
        makeAlert({ id: 'storm', title: 'Tempestade' }),
        makeAlert({ id: 'wind', title: 'Vendaval' }),
      ],
      NOW,
    )
    expect(rain).toMatchObject({ inEffect: true, rainRelated: true, countsForRisk: true })
    expect(humidity).toMatchObject({ inEffect: true, rainRelated: false, countsForRisk: false })
    expect(future).toMatchObject({ inEffect: false, rainRelated: true, countsForRisk: false })
    expect(storm).toMatchObject({ countsForRisk: true })
    expect(wind).toMatchObject({ rainRelated: false, countsForRisk: false })
  })

  it('reconhece os tipos de evento de chuva do INMET, com ou sem acento', () => {
    const titles = ['Chuvas Intensas', 'Acumulado de Chuva', 'Tempestade', 'Alagamento', 'Inundação']
    const evaluated = evaluateOfficialAlerts(titles.map((title) => makeAlert({ title })), NOW)
    expect(evaluated.every((alert) => alert.rainRelated)).toBe(true)

    const unrelated = ['Onda de Calor', 'Declínio de Temperatura', 'Geada', 'Baixa Umidade', 'Vendaval']
    const evaluatedUnrelated = evaluateOfficialAlerts(unrelated.map((title) => makeAlert({ title })), NOW)
    expect(evaluatedUnrelated.some((alert) => alert.rainRelated)).toBe(false)
  })
})
