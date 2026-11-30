import type { CemadenClient } from '../providers/cemaden/cemaden-client.js'
import { findCemadenStationById } from '../providers/cemaden/cemaden-stations.js'
import { SAO_PAULO_IBGE_CODE } from '../providers/cge-sp/cge-sp-stations.js'
import type {
  CemadenReading,
  CemadenReadingRepository,
} from '../repositories/cemaden-reading-repository.js'
import type { CollectorResult, CollectorTask } from './collector-task.js'

/** Posto sem leitura há mais que isso conta como parado na mensagem da coleta. */
const STALE_AFTER_MS = 6 * 60 * 60 * 1000
/**
 * Medição mais adiantada que isso em relação à coleta: relógio do posto desregulado (visto em
 * 30/11/2026 em 3 postos, até 17 min à frente). A leitura é guardada como publicada.
 */
const AHEAD_TOLERANCE_MS = 5 * 60 * 1000

export interface CollectCemadenStationsDependencies {
  client: Pick<CemadenClient, 'fetchStateReadings'>
  repository: CemadenReadingRepository
}

/**
 * Leituras dos pluviômetros do CEMADEN na capital (B-48): 79 postos, uma leitura a cada 10 min,
 * sem cadastro. Dobra a densidade da rede de chuva observada em relação às estações do CGE e
 * alimenta o histórico que não existe aberto (V-09). Só guarda dados brutos, sem decidir risco.
 */
export class CollectCemadenStationsService implements CollectorTask {
  readonly source = 'cemaden-stations'

  constructor(private readonly deps: CollectCemadenStationsDependencies) {}

  async execute(now: Date): Promise<CollectorResult> {
    const { readings, invalidCount } = await this.deps.client.fetchStateReadings('SP')
    const capital = readings.filter((reading) => reading.ibgeCode === SAO_PAULO_IBGE_CODE)
    if (capital.length === 0) {
      throw new Error('CEMADEN não devolveu nenhum pluviômetro da capital')
    }

    const fetchedAt = now.toISOString()
    const toSave: CemadenReading[] = []
    let withoutTime = 0
    let stale = 0
    let ahead = 0
    const outsideCatalog: string[] = []

    for (const reading of capital) {
      if (!findCemadenStationById(reading.stationId)) {
        outsideCatalog.push(reading.stationId)
      }
      if (reading.measuredAt === null) {
        withoutTime += 1
        continue
      }
      const ageMs = now.getTime() - Date.parse(reading.measuredAt)
      if (ageMs > STALE_AFTER_MS) {
        stale += 1
      } else if (ageMs < -AHEAD_TOLERANCE_MS) {
        ahead += 1
      }
      toSave.push({
        stationId: reading.stationId,
        measuredAt: reading.measuredAt,
        fetchedAt,
        lastValueMm: reading.lastValueMm,
        acc1hMm: reading.acc1hMm,
        acc3hMm: reading.acc3hMm,
        acc6hMm: reading.acc6hMm,
        acc12hMm: reading.acc12hMm,
        acc24hMm: reading.acc24hMm,
        acc48hMm: reading.acc48hMm,
        acc72hMm: reading.acc72hMm,
        acc96hMm: reading.acc96hMm,
      })
    }

    const { newCount } = await this.deps.repository.saveReadings(toSave)

    const notes = [
      `CEMADEN: ${capital.length} postos na capital, ${newCount} leituras novas`,
      `${stale} parados há mais de 6 h`,
    ]
    if (ahead > 0) {
      notes.push(`${ahead} com horário adiantado (relógio do posto)`)
    }
    if (withoutTime > 0) {
      notes.push(`${withoutTime} sem horário legível`)
    }
    if (invalidCount > 0) {
      notes.push(`${invalidCount} registros malformados na UF`)
    }
    if (outsideCatalog.length > 0) {
      notes.push(`fora do catálogo (rode cemaden:stations): ${outsideCatalog.join(', ')}`)
    }
    return { itemsCount: newCount, message: notes.join(' · ') }
  }
}
