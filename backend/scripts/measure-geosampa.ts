/**
 * Mede a cobertura das manchas modeladas do GeoSampa (5, 25 e 100 anos) nos 7 pontos curados,
 * na área avaliada de ~1,5 km do ponto (V-08, docs/07 §4.1). Conta células com
 * `resultType=hits` e imprime a tabela em Markdown para atualizar o docs/07.
 *
 *   npm run geosampa:measure            # só contagem (rápido)
 *   npm run geosampa:measure -- --fetch # também baixa as células paginadas e mede tempo/status
 */
import type { FloodReturnPeriodYears } from '../src/providers/flood-susceptibility-provider.js'
import { FLOOD_RETURN_PERIODS } from '../src/providers/flood-susceptibility-provider.js'
import {
  GeoSampaWfsProvider,
  bboxAroundPoint,
} from '../src/providers/geosampa/geosampa-wfs-provider.js'
import { CURATED_OOH_GEOMETRIES } from '../src/repositories/in-memory/curated-ooh-geometries.js'

const EVALUATED_AREA_RADIUS_METERS = 1_500

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

function formatCount(value: number): string {
  return value.toLocaleString('pt-BR')
}

async function main(): Promise<void> {
  const shouldFetch = process.argv.includes('--fetch')
  const provider = new GeoSampaWfsProvider()

  const rows: Array<{ id: string; counts: Record<FloodReturnPeriodYears, number> }> = []
  for (const asset of CURATED_OOH_GEOMETRIES) {
    const bbox = bboxAroundPoint(asset.latitude, asset.longitude, EVALUATED_AREA_RADIUS_METERS)
    const counts = await Promise.all(
      FLOOD_RETURN_PERIODS.map((period) => provider.countFloodCells(bbox, period)),
    )
    rows.push({ id: asset.id, counts: { 5: counts[0] ?? 0, 25: counts[1] ?? 0, 100: counts[2] ?? 0 } })

    if (shouldFetch) {
      for (const period of FLOOD_RETURN_PERIODS) {
        const startedAt = Date.now()
        const result = await provider.getFloodCells(bbox, period)
        writeLine(
          `${asset.id} ${period} anos: ${result.status}, ${result.cells.length}/${result.numberMatched ?? '?'} células, ` +
            `${result.pagesFetched} páginas (${result.pagesFailed} falhas), ${Date.now() - startedAt} ms` +
            (result.errorMessage ? ` — ${result.errorMessage}` : ''),
        )
      }
    }
  }

  rows.sort((a, b) => b.counts[25] - a.counts[25] || b.counts[100] - a.counts[100])

  writeLine()
  writeLine(`Células por ponto curado (bbox de ±${EVALUATED_AREA_RADIUS_METERS} m, resultType=hits):`)
  writeLine()
  writeLine('| Ponto curado | 5 anos | 25 anos | 100 anos |')
  writeLine('| :--- | ---: | ---: | ---: |')
  for (const row of rows) {
    writeLine(
      `| \`${row.id}\` | ${formatCount(row.counts[5])} | ${formatCount(row.counts[25])} | ${formatCount(row.counts[100])} |`,
    )
  }
  const maxCells = Math.max(...rows.map((row) => row.counts[100]))
  writeLine()
  writeLine(`Maior contagem: ${formatCount(maxCells)} células (${Math.ceil(maxCells / 1_000)} páginas de 1.000).`)
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
