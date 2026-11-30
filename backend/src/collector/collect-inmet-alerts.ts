import { SAO_PAULO_IBGE_CODE } from '../providers/cge-sp/cge-sp-stations.js'
import type { OfficialAlertsProvider } from '../providers/official-alerts-provider.js'
import type { InmetAlertSnapshotRepository } from '../repositories/inmet-alert-snapshot-repository.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

/** Centro da capital (Sé), usado para o casamento por polígono dos avisos. */
const SAO_PAULO_CENTER = { lat: -23.5505, lon: -46.6333 }

export interface CollectInmetAlertsDependencies {
  provider: OfficialAlertsProvider
  repository: InmetAlertSnapshotRepository
}

/**
 * Cópias dos avisos INMET vigentes para a capital. O replay atual ignora o INMET; com esta
 * coleta, os cenários "dia seco com aviso INMET" (B-35) passam a ser reproduzíveis.
 */
export class CollectInmetAlertsService implements CollectorTask {
  readonly source = 'inmet-alerts'

  constructor(private readonly deps: CollectInmetAlertsDependencies) {}

  async execute(now: Date): Promise<CollectorResult> {
    const alerts = await this.deps.provider.getActiveAlerts({
      ibgeCode: SAO_PAULO_IBGE_CODE,
      lat: SAO_PAULO_CENTER.lat,
      lon: SAO_PAULO_CENTER.lon,
    })
    const { newCount, seenCount } = await this.deps.repository.upsertAlerts(now.toISOString(), alerts)
    return { itemsCount: seenCount, message: `INMET: ${seenCount} avisos vigentes (${newCount} novos)` }
  }
}
