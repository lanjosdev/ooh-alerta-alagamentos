/**
 * Estado da rotina de evidências guardado no armazenamento (B-47 e B-06 completos, migração v10).
 * Os instantes vêm em milissegundos (relógio da rotina); o SQLite guarda em ISO-8601.
 */

/** Estado de estabilidade de uma evidência (`forecast:*`, `inmet:*`, `station:*`), B-06. */
export interface StabilityStateRecord {
  key: string
  stableLevel: number
  risingLevel: number | null
  risingSinceMs: number
  lastAtOrAboveStableMs: number
  lastObservedMs: number
}

export type EvidenceStationNetwork = 'cge' | 'cemaden'

/** Amostra de uma estação: acumulado do período (CGE) ou chuva da medição de 10 min (CEMADEN). */
export interface EvidenceSampleRecord {
  atMs: number
  valueMm: number
}

/** Estado de uma estação de chuva na rotina (intensidade, quarentena, nível estável), B-46/B-47. */
export interface StationStateRecord {
  /** Id da estação do CGE ou `cemaden:<idestacao>`. */
  key: string
  network: EvidenceStationNetwork
  samples: EvidenceSampleRecord[]
  intensityMmPerHour: number | null
  effectiveMmPerHour: number | null
  effectiveAtMs: number | null
  strongLastCycle: boolean
  quarantined: boolean
  stableLevel: 0 | 1
  lastReadAtMs: number | null
  firstReadAtMs: number | null
  lastRainAtMs: number | null
}

export interface EvidenceStateSnapshot {
  /** Instante em que o estado foi gravado (fim do ciclo). */
  savedAtMs: number
  stability: StabilityStateRecord[]
  stations: StationStateRecord[]
}

/**
 * Como o ciclo começou:
 * - `continuo`: ciclo seguinte de uma rotina já em execução;
 * - `retomada`: primeiro ciclo depois de iniciar, com o estado gravado restaurado (até 1 ciclo);
 * - `inicio_limpo`: primeiro ciclo depois de iniciar, sem estado (nenhum gravado ou velho demais).
 */
export type EvidenceRoutineStartKind = 'continuo' | 'retomada' | 'inicio_limpo'

export interface EvidenceRoutineRun {
  id: number
  startedAt: string
  finishedAt: string | null
  status: 'em_andamento' | 'ok' | 'erro'
  startKind: EvidenceRoutineStartKind
  /** Só no primeiro ciclo depois de iniciar: minutos desde o fim do ciclo anterior (a lacuna). */
  gapMinutes: number | null
  stationsRead: number | null
  stationsFailed: number | null
  cemadenPostsRead: number | null
  error: string | null
}

export interface EvidenceStateRepository {
  /** Último estado gravado, ou `null` se não houver nenhum. */
  loadSnapshot(): Promise<EvidenceStateSnapshot | null>
  /** Registra o início de um ciclo e devolve o id. */
  startRun(run: {
    startedAt: string
    startKind: EvidenceRoutineStartKind
    gapMinutes: number | null
  }): Promise<number>
  /** Fecha o ciclo e substitui o estado gravado, numa transação só. */
  completeRun(
    runId: number,
    result: {
      finishedAt: string
      stationsRead: number
      stationsFailed: number
      cemadenPostsRead: number
    },
    snapshot: EvidenceStateSnapshot,
  ): Promise<void>
  failRun(runId: number, result: { finishedAt: string; error: string }): Promise<void>
  /** Ciclo mais recente (por início), ou `null`. */
  lastRun(): Promise<EvidenceRoutineRun | null>
  listRuns(filter?: { since?: string }): Promise<EvidenceRoutineRun[]>
}
