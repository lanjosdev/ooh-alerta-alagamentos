import { describe, expect, it } from 'vitest'
import { EvidenceStabilityTracker } from './evidence-stability-tracker.js'

const MIN = 60_000
const POLICY = { confirmMinutes: 10, holdMinutes: 30 }

describe('EvidenceStabilityTracker (B-06 v1)', () => {
  it('sobe só depois de o nível bruto se sustentar pelo tempo de confirmação', () => {
    const tracker = new EvidenceStabilityTracker()
    expect(tracker.observe('forecast:a', 1, 0, POLICY)).toBe(0)
    expect(tracker.observe('forecast:a', 1, 5 * MIN, POLICY)).toBe(0)
    expect(tracker.observe('forecast:a', 1, 10 * MIN, POLICY)).toBe(1)
    expect(tracker.getStableLevel('forecast:a')).toBe(1)
  })

  it('um pico isolado não sobe: a confirmação recomeça se o bruto cair no meio', () => {
    const tracker = new EvidenceStabilityTracker()
    tracker.observe('station:1', 1, 0, POLICY)
    expect(tracker.observe('station:1', 0, 5 * MIN, POLICY)).toBe(0)
    expect(tracker.observe('station:1', 1, 10 * MIN, POLICY)).toBe(0)
    expect(tracker.observe('station:1', 1, 20 * MIN, POLICY)).toBe(1)
  })

  it('desce só depois da permanência mínima (histerese) e não oscila entre ciclos', () => {
    const tracker = new EvidenceStabilityTracker()
    const policy = { confirmMinutes: 0, holdMinutes: 30 }
    expect(tracker.observe('inmet:1', 1, 0, policy)).toBe(1)
    expect(tracker.observe('inmet:1', 0, 15 * MIN, policy)).toBe(1)
    expect(tracker.observe('inmet:1', 1, 20 * MIN, policy)).toBe(1)
    expect(tracker.observe('inmet:1', 0, 40 * MIN, policy)).toBe(1)
    expect(tracker.observe('inmet:1', 0, 50 * MIN, policy)).toBe(0)
  })

  it('sem confirmação, sobe na primeira observação', () => {
    const tracker = new EvidenceStabilityTracker()
    expect(tracker.observe('inmet:2', 1, 0, { confirmMinutes: 0, holdMinutes: 0 })).toBe(1)
    expect(tracker.observe('inmet:2', 0, 1, { confirmMinutes: 0, holdMinutes: 0 })).toBe(0)
  })

  it('guarda o estado por evidência, independente de quem consulta', () => {
    const tracker = new EvidenceStabilityTracker()
    tracker.observe('forecast:a', 1, 0, POLICY)
    tracker.observe('forecast:a', 1, 10 * MIN, POLICY)
    expect(tracker.getStableLevel('forecast:a')).toBe(1)
    expect(tracker.getStableLevel('forecast:b')).toBe(0)
  })

  it('reinicia a chave quando o tempo volta para trás (replay)', () => {
    const tracker = new EvidenceStabilityTracker()
    tracker.observe('forecast:a', 1, 60 * MIN, POLICY)
    tracker.observe('forecast:a', 1, 70 * MIN, POLICY)
    expect(tracker.getStableLevel('forecast:a')).toBe(1)
    expect(tracker.observe('forecast:a', 1, 0, POLICY)).toBe(0)
  })

  it('sobe para o menor nível sustentado na janela de confirmação', () => {
    const tracker = new EvidenceStabilityTracker()
    tracker.observe('k', 2, 0, POLICY)
    tracker.observe('k', 1, 5 * MIN, POLICY)
    expect(tracker.observe('k', 2, 10 * MIN, POLICY)).toBe(1)
    expect(tracker.observe('k', 2, 20 * MIN, POLICY)).toBe(2)
  })

  it('exporta só o observado recentemente e restaura sem sobrescrever o que já foi visto (PR 4E)', () => {
    const before = new EvidenceStabilityTracker()
    before.observe('forecast:velha', 1, 0, POLICY)
    before.observe('forecast:a', 1, 100 * MIN, POLICY)
    before.observe('forecast:a', 1, 110 * MIN, POLICY)
    before.observe('inmet:b', 1, 110 * MIN, POLICY)
    const exported = before.exportStates(60 * MIN)
    expect(exported.map((state) => state.key)).toEqual(['forecast:a', 'inmet:b'])

    const after = new EvidenceStabilityTracker()
    after.observe('inmet:b', 0, 111 * MIN, POLICY)
    after.importStates(exported)
    // Restaurado: a previsão continua estável, sem reconfirmar 10 min.
    expect(after.observe('forecast:a', 1, 112 * MIN, POLICY)).toBe(1)
    // Já observado nesta execução: o estado gravado não volta por cima.
    expect(after.getStableLevel('inmet:b')).toBe(0)
  })
})
