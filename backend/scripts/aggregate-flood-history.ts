/**
 * Agregação da base histórica por trecho (B-15): dias com alagamento por trecho dos pontos
 * preparados em 6 meses, 1, 2, 3 e 5 anos até ontem. Rode depois de `npm run history:locate`.
 *
 *   npm run history:aggregate
 *   npm run history:aggregate -- --reference-date=2026-03-31
 */
import { parseArgs } from 'node:util'
import { env } from '../src/env.js'
import { logger } from '../src/lib/logger.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { AggregateFloodHistoryService } from '../src/services/history/aggregate-flood-history-service.js'
import { openStorageDatabase } from '../src/storage/sqlite-database.js'
import { isValidCalendarDate } from '../src/utils/temporal.js'

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'reference-date': { type: 'string' } } })
  const referenceDate = values['reference-date']
  if (referenceDate !== undefined && !isValidCalendarDate(referenceDate)) {
    throw new Error('--reference-date deve ser uma data YYYY-MM-DD válida')
  }

  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)
  try {
    const service = new AggregateFloodHistoryService({
      historyRepository: repositories.cgeHistory,
      locationRepository: repositories.cgeOccurrenceLocations,
      sigrcRepository: repositories.sigrcOccurrences,
      floodHistoryRepository: repositories.floodHistory,
      oohAssetRepository: repositories.oohAssets,
      historicalWeightRepository: repositories.historicalWeights,
    })
    const result = await service.execute({ referenceDate })
    logger.info(
      result,
      `Histórico agregado até ${result.aggregation.referenceDate}: ${result.segments} trechos com alagamento em 5 anos, ${result.aggregation.missingDays} dias sem cópia do CGE`,
    )
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'Falha na agregação da base histórica')
  process.exitCode = 1
})
