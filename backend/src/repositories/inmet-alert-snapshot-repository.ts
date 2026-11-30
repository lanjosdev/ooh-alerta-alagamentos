import type { OfficialWeatherAlert } from '../providers/official-alerts-provider.js'

export interface StoredInmetAlert {
  alert: OfficialWeatherAlert
  firstSeenAt: string
  lastSeenAt: string
}

export interface InmetAlertSnapshotRepository {
  /** Upsert por id do aviso: guarda a primeira e a última vez em que o aviso foi visto. */
  upsertAlerts(
    fetchedAt: string,
    alerts: OfficialWeatherAlert[],
  ): Promise<{ newCount: number; seenCount: number }>
  /** Avisos cuja vigência (`startsAt`–`endsAt`) cruza o intervalo informado. */
  listAlerts(filter?: { activeFrom?: string; activeUntil?: string }): Promise<StoredInmetAlert[]>
}
