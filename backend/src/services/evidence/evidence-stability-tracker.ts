import type { StabilityStateRecord } from '../../repositories/evidence-state-repository.js'
import type { StabilityPolicy } from './provisional-evidence-thresholds.js'

interface EvidenceStabilityState {
  stableLevel: number
  /**
   * Subida em confirmação: menor nível bruto visto acima do estável desde `risingSinceMs`.
   * `null` quando o bruto não está acima do estável.
   */
  risingLevel: number | null
  risingSinceMs: number
  /** Último instante em que o bruto esteve no nível estável ou acima (base da histerese). */
  lastAtOrAboveStableMs: number
  lastObservedMs: number
}

/**
 * Estabilidade por evidência, em memória (B-06 v1, critério C7 do docs/06 e docs/11 §6).
 *
 * A chave é a **evidência** (`forecast:<lat>:<lon>`, `inmet:<id>`, `station:<id>`), não o ponto
 * OOH: clique livre e ponto salvo no mesmo lugar herdam o mesmo estado.
 * - **Sobe** só quando o bruto fica acima do estável por `confirmMinutes`, sem cair no meio; o
 *   estável sobe para o menor nível sustentado nesse intervalo.
 * - **Desce** só depois de `holdMinutes` com o bruto abaixo do estável (histerese).
 * - O tempo é o da observação (`atMs`), o que permite usar o mesmo tracker no replay. Se o tempo
 *   voltar para trás numa chave, o estado dela é reiniciado.
 *
 * O estado é gravado pela rotina de evidências ao fim de cada ciclo (`exportStates`) e restaurado
 * no início dela (`importStates`) quando tem até 1 ciclo (B-06 completo, PR 4E).
 */
export class EvidenceStabilityTracker {
  private readonly states = new Map<string, EvidenceStabilityState>()

  observe(key: string, rawLevel: number, atMs: number, policy: StabilityPolicy): number {
    const confirmMs = policy.confirmMinutes * 60_000
    const holdMs = policy.holdMinutes * 60_000
    let state = this.states.get(key)

    if (!state || atMs < state.lastObservedMs) {
      state = {
        stableLevel: 0,
        risingLevel: null,
        risingSinceMs: atMs,
        lastAtOrAboveStableMs: atMs,
        lastObservedMs: atMs,
      }
      this.states.set(key, state)
    }
    state.lastObservedMs = atMs

    if (rawLevel > state.stableLevel) {
      if (state.risingLevel === null) {
        state.risingLevel = rawLevel
        state.risingSinceMs = atMs
      } else {
        state.risingLevel = Math.min(state.risingLevel, rawLevel)
      }
      if (atMs - state.risingSinceMs >= confirmMs) {
        state.stableLevel = state.risingLevel
        state.risingLevel = rawLevel > state.stableLevel ? rawLevel : null
        state.risingSinceMs = atMs
      }
    } else {
      state.risingLevel = null
    }

    if (rawLevel >= state.stableLevel) {
      state.lastAtOrAboveStableMs = atMs
    } else if (atMs - state.lastAtOrAboveStableMs >= holdMs) {
      state.stableLevel = rawLevel
      state.lastAtOrAboveStableMs = atMs
    }

    return state.stableLevel
  }

  /** Nível estável atual de uma evidência (0 se nunca observada). */
  getStableLevel(key: string): number {
    return this.states.get(key)?.stableLevel ?? 0
  }

  clear(): void {
    this.states.clear()
  }

  /** Estados observados desde `observedSinceMs` (os mais velhos não voltam a valer). */
  exportStates(observedSinceMs: number): StabilityStateRecord[] {
    return [...this.states.entries()]
      .filter(([, state]) => state.lastObservedMs >= observedSinceMs)
      .map(([key, state]) => ({ key, ...state }))
  }

  /** Restaura estados gravados; uma chave já observada nesta execução não é sobrescrita. */
  importStates(records: readonly StabilityStateRecord[]): void {
    for (const { key, ...state } of records) {
      if (!this.states.has(key)) {
        this.states.set(key, { ...state })
      }
    }
  }
}
