import type { DatabaseSync } from 'node:sqlite'
import type { CemadenReadingRepository } from '../cemaden-reading-repository.js'
import type { CgeFloodingSnapshotRepository } from '../cge-flooding-snapshot-repository.js'
import type { CgeHistoryRepository } from '../cge-history-repository.js'
import type { CgeOccurrenceLocationRepository } from '../cge-occurrence-location-repository.js'
import type { CollectorRunRepository } from '../collector-run-repository.js'
import type { EvidenceStateRepository } from '../evidence-state-repository.js'
import type { FloodHistoryRepository } from '../flood-history-repository.js'
import type { HistoricalWeightRepository } from '../historical-weight-repository.js'
import type { InmetAlertSnapshotRepository } from '../inmet-alert-snapshot-repository.js'
import type { IssuedForecastRepository } from '../issued-forecast-repository.js'
import type { OohAssetRepository } from '../ooh-asset-repository.js'
import type { PointMonitoringRepository } from '../point-monitoring-repository.js'
import type { SigrcOccurrenceRepository } from '../sigrc-occurrence-repository.js'
import type { StationReadingRepository } from '../station-reading-repository.js'
import { SqliteCemadenReadingRepository } from './sqlite-cemaden-reading-repository.js'
import { SqliteCgeFloodingSnapshotRepository } from './sqlite-cge-flooding-snapshot-repository.js'
import { SqliteCgeHistoryRepository } from './sqlite-cge-history-repository.js'
import { SqliteCgeOccurrenceLocationRepository } from './sqlite-cge-occurrence-location-repository.js'
import { SqliteCollectorRunRepository } from './sqlite-collector-run-repository.js'
import { SqliteEvidenceStateRepository } from './sqlite-evidence-state-repository.js'
import { SqliteFloodHistoryRepository } from './sqlite-flood-history-repository.js'
import { SqliteHistoricalWeightRepository } from './sqlite-historical-weight-repository.js'
import { SqliteInmetAlertSnapshotRepository } from './sqlite-inmet-alert-snapshot-repository.js'
import { SqliteIssuedForecastRepository } from './sqlite-issued-forecast-repository.js'
import { SqliteOohAssetRepository } from './sqlite-ooh-asset-repository.js'
import { SqlitePointMonitoringRepository } from './sqlite-point-monitoring-repository.js'
import { SqliteSigrcOccurrenceRepository } from './sqlite-sigrc-occurrence-repository.js'
import { SqliteStationReadingRepository } from './sqlite-station-reading-repository.js'

/** Repositórios da camada de armazenamento única, todos sobre a mesma conexão SQLite. */
export interface StorageRepositories {
  collectorRuns: CollectorRunRepository
  sigrcOccurrences: SigrcOccurrenceRepository
  cgeFloodingSnapshots: CgeFloodingSnapshotRepository
  cgeHistory: CgeHistoryRepository
  cgeOccurrenceLocations: CgeOccurrenceLocationRepository
  floodHistory: FloodHistoryRepository
  historicalWeights: HistoricalWeightRepository
  stationReadings: StationReadingRepository
  inmetAlerts: InmetAlertSnapshotRepository
  issuedForecasts: IssuedForecastRepository
  cemadenReadings: CemadenReadingRepository
  oohAssets: OohAssetRepository
  evidenceStates: EvidenceStateRepository
  pointMonitoring: PointMonitoringRepository
}

export function createSqliteRepositories(db: DatabaseSync): StorageRepositories {
  return {
    collectorRuns: new SqliteCollectorRunRepository(db),
    sigrcOccurrences: new SqliteSigrcOccurrenceRepository(db),
    cgeFloodingSnapshots: new SqliteCgeFloodingSnapshotRepository(db),
    cgeHistory: new SqliteCgeHistoryRepository(db),
    cgeOccurrenceLocations: new SqliteCgeOccurrenceLocationRepository(db),
    floodHistory: new SqliteFloodHistoryRepository(db),
    historicalWeights: new SqliteHistoricalWeightRepository(db),
    stationReadings: new SqliteStationReadingRepository(db),
    inmetAlerts: new SqliteInmetAlertSnapshotRepository(db),
    issuedForecasts: new SqliteIssuedForecastRepository(db),
    cemadenReadings: new SqliteCemadenReadingRepository(db),
    oohAssets: new SqliteOohAssetRepository(db),
    evidenceStates: new SqliteEvidenceStateRepository(db),
    pointMonitoring: new SqlitePointMonitoringRepository(db),
  }
}
