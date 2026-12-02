/**
 * Localização das ocorrências históricas do CGE nas áreas dos pontos preparados (B-14, DEC-19).
 *
 *   npm run history:locate                      # localiza o que falta (sem rede)
 *   npm run history:locate -- --force           # refaz tudo
 *   npm run history:locate-report               # só o relatório de qualidade
 *   npm run history:locate-report -- --from=2025-12-01 --to=2026-03-31
 *
 * O relatório mostra a taxa de não localizadas (aproximadas ÷ (trecho + aproximadas)) por ponto
 * e por bairro, e os pares via + referência recorrentes que ficaram aproximados (candidatos à
 * tabela curada em src/services/history/curated-occurrence-locations.ts).
 */
import { parseArgs } from 'node:util'
import { env } from '../src/env.js'
import { logger } from '../src/lib/logger.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { LocateHistoricalOccurrencesService } from '../src/services/history/locate-historical-occurrences-service.js'
import { buildLocationReport, type LocationQualityCount } from '../src/services/history/location-report.js'
import { openStorageDatabase } from '../src/storage/sqlite-database.js'

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

function formatCount(count: LocationQualityCount): string {
  const total = count.trecho + count.aproximada
  const rate = count.notLocatedRate === null ? '—' : `${Math.round(count.notLocatedRate * 1000) / 10}%`
  return `${total} na área · ${count.trecho} no trecho · ${count.aproximada} aproximadas · não localizadas ${rate}`
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      force: { type: 'boolean', default: false },
      'report-only': { type: 'boolean', default: false },
      from: { type: 'string' },
      to: { type: 'string' },
      'min-recurrence': { type: 'string', default: '2' },
    },
  })

  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)
  try {
    if (!values['report-only']) {
      const service = new LocateHistoricalOccurrencesService({
        historyRepository: repositories.cgeHistory,
        locationRepository: repositories.cgeOccurrenceLocations,
        oohAssetRepository: repositories.oohAssets,
      })
      const result = await service.execute({ force: values.force })
      logger.info(result, `Localização: ${result.located} ocorrência(s) localizada(s), ${result.skipped} já em dia`)
    }

    const occurrences = await repositories.cgeHistory.listOccurrences({ from: values.from, to: values.to })
    const locations = await repositories.cgeOccurrenceLocations.listLocations()
    const report = buildLocationReport(occurrences, locations, {
      minRecurrence: Number(values['min-recurrence']),
    })

    writeLine(`Ocorrências do histórico: ${report.occurrences}`)
    writeLine(
      `Qualidade: ${report.byQuality.trecho} no trecho · ${report.byQuality.aproximada} aproximadas · ${report.byQuality.fora_do_piloto} fora do piloto`,
    )
    writeLine(`Piloto: ${formatCount(report.pilot)}`)
    writeLine()
    writeLine('Por ponto:')
    for (const point of report.byPoint) {
      writeLine(`  ${point.pointId.padEnd(30)} ${formatCount(point)}`)
    }
    writeLine()
    writeLine('Por bairro do CGE:')
    for (const neighborhood of report.byNeighborhood) {
      writeLine(`  ${neighborhood.neighborhood.padEnd(30)} ${formatCount(neighborhood)}`)
    }
    writeLine()
    writeLine(`Pares aproximados recorrentes (candidatos à tabela curada): ${report.recurringUnresolved.length}`)
    for (const pair of report.recurringUnresolved.slice(0, 40)) {
      writeLine(
        `  ${String(pair.count).padStart(3)}× ${pair.street} | ${pair.reference ?? '(sem referência)'} | ${pair.reason ?? ''} | ${pair.pointIds.join(', ')}`,
      )
    }
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'Falha na localização do histórico do CGE')
  process.exitCode = 1
})
