import { describe, expect, it } from 'vitest'
import { applyIntensityDecay, computeRecentIntensity, rainBetweenSamples } from './rain-intensity.js'

const MIN = 60_000

describe('rain-intensity (B-46)', () => {
  it('mede a intensidade recente pela janela, não pelo acumulado do período', () => {
    const samples = [
      { atMs: 0, currentPeriodMm: 40 },
      { atMs: 5 * MIN, currentPeriodMm: 41 },
      { atMs: 10 * MIN, currentPeriodMm: 42 },
      { atMs: 15 * MIN, currentPeriodMm: 43 },
    ]
    // 3 mm em 15 min = 12 mm/h, apesar dos 43 mm acumulados
    expect(computeRecentIntensity(samples, 15, 2.5)).toBe(12)
  })

  it('garoa acumulada sem chuva atual dá intensidade zero', () => {
    const samples = [
      { atMs: 0, currentPeriodMm: 30 },
      { atMs: 15 * MIN, currentPeriodMm: 30 },
    ]
    expect(computeRecentIntensity(samples, 15, 2.5)).toBe(0)
  })

  it('ignora leituras fora da janela e não mede com uma leitura só', () => {
    expect(computeRecentIntensity([{ atMs: 0, currentPeriodMm: 5 }], 15, 2.5)).toBeNull()
    const old = [
      { atMs: 0, currentPeriodMm: 0 },
      { atMs: 40 * MIN, currentPeriodMm: 20 },
    ]
    expect(computeRecentIntensity(old, 15, 2.5)).toBeNull()
  })

  it('trata o zeramento do contador como chuva desde o zeramento', () => {
    expect(
      rainBetweenSamples({ atMs: 0, currentPeriodMm: 25 }, { atMs: 5 * MIN, currentPeriodMm: 2 }),
    ).toBe(2)
    const samples = [
      { atMs: 0, currentPeriodMm: 25 },
      { atMs: 5 * MIN, currentPeriodMm: 26 },
      { atMs: 10 * MIN, currentPeriodMm: 1 },
    ]
    // 1 mm antes + 1 mm depois do zeramento em 10 min = 12 mm/h
    expect(computeRecentIntensity(samples, 15, 2.5)).toBe(12)
  })

  it('aplica decaimento pela meia-vida e não deixa a intensidade sumir de uma vez', () => {
    expect(
      applyIntensityDecay({
        instantMmPerHour: 0,
        previousEffectiveMmPerHour: 40,
        elapsedMs: 15 * MIN,
        halfLifeMinutes: 15,
      }),
    ).toBe(20)
    expect(
      applyIntensityDecay({
        instantMmPerHour: 30,
        previousEffectiveMmPerHour: 40,
        elapsedMs: 15 * MIN,
        halfLifeMinutes: 15,
      }),
    ).toBe(30)
    expect(
      applyIntensityDecay({
        instantMmPerHour: null,
        previousEffectiveMmPerHour: null,
        elapsedMs: 0,
        halfLifeMinutes: 15,
      }),
    ).toBeNull()
  })
})
