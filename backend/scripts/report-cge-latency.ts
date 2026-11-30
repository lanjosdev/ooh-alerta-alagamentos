/**
 * V-01 — Atraso real de registro e de encerramento do CGE, a partir das cópias de
 * `alagamentos.jsp` guardadas pelo coletor da temporada.
 *
 *   npm run report:cge-latency
 *   npm run report:cge-latency -- --from=2026-12-01 --to=2026-12-31 --max-gap=15
 */
import { parseArgs } from 'node:util'
import { buildCgeLatencyReport, type DelayStatistics } from '../src/collector/cge-latency-report.js'
import { env } from '../src/env.js'
import { createSqliteRepositories } from '../src/repositories/sqlite/sqlite-repositories.js'
import { openStorageDatabase } from '../src/storage/sqlite-database.js'

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

function formatStats(label: string, stats: DelayStatistics | null): string {
  if (!stats) {
    return `${label}: sem ocorrências medíveis (coleta contínua) no período`
  }
  return `${label}: ${stats.count} ocorrências · mediana ${stats.medianMinutes} min · p90 ${stats.p90Minutes} min · máx ${stats.maxMinutes} min`
}

function formatDelay(value: number | null, measurable: boolean): string {
  if (value === null) {
    return '—'
  }
  return measurable ? `${value} min` : `(${value} min*)`
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      'max-gap': { type: 'string', default: '15' },
    },
  })
  const maxGapMinutes = Number(values['max-gap'])
  if (!Number.isFinite(maxGapMinutes) || maxGapMinutes <= 0) {
    throw new Error('--max-gap deve ser um número positivo de minutos')
  }

  const db = openStorageDatabase(env.STORAGE_PATH)
  const repositories = createSqliteRepositories(db)

  try {
    const occurrences = await repositories.cgeFloodingSnapshots.listTrackedOccurrences({
      referenceDateFrom: values.from,
      referenceDateTo: values.to,
    })
    const okRuns = (await repositories.collectorRuns.listBySource('cge-floodings')).filter(
      (run) => run.status === 'ok',
    )
    const report = buildCgeLatencyReport(
      occurrences,
      okRuns.map((run) => run.startedAt),
      maxGapMinutes,
    )

    writeLine(`V-01 — atraso do CGE (${occurrences.length} ocorrências acompanhadas)`)
    writeLine(formatStats('Registro (início da janela → primeira aparição)', report.registration))
    writeLine(formatStats('Encerramento (fim da janela → primeira cópia inativa)', report.closing))
    writeLine()
    for (const entry of report.entries) {
      writeLine(
        `${entry.referenceDate} ${entry.windowStart ?? '--:--'}–${entry.windowEnd ?? '--:--'} ` +
          `${entry.street} (${entry.neighborhood}) · registro ${formatDelay(entry.registrationDelayMinutes, entry.registrationMeasurable)}` +
          ` · encerramento ${formatDelay(entry.closingDelayMinutes, entry.closingMeasurable)}`,
      )
    }
    if (report.entries.some((entry) => !entry.registrationMeasurable || !entry.closingMeasurable)) {
      writeLine()
      writeLine('* fora das estatísticas: havia lacuna de coleta no intervalo medido.')
    }
  } finally {
    db.close()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
