/**
 * Cenários de referência (B-35): varre dias candidatos e grava as fixtures do replay.
 *
 *   npm run scenarios:record -- --scan --from=2025-12-01 --to=2026-03-31
 *   npm run scenarios:record -- --date=2026-01-15 --date=2026-02-03
 *
 * A varredura consulta o CGE dia a dia (com intervalo educado) e o arquivo de chuva do Open-Meteo
 * para a capital. A gravação salva, em src/scenarios/__fixtures__/<data>/, o HTML do CGE do dia e
 * a série horária do Open-Meteo de cada ponto curado.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { env } from '../src/env.js'
import { CgeSpPagesClient } from '../src/providers/cge-sp/cge-sp-pages.js'
import {
  parseCgeFloodingPageDate,
  parseCgeFloodingPointsHtml,
} from '../src/providers/cge-sp/cge-sp-parser.js'
import type { HistoricalForecastDay } from '../src/providers/forecast-provider.js'
import { OpenMeteoForecastProvider } from '../src/providers/open-meteo/open-meteo-forecast-provider.js'
import { InMemoryOohAssetRepository } from '../src/repositories/in-memory/in-memory-ooh-asset-repository.js'
import { writeScenarioDayFixture } from '../src/scenarios/scenario-fixtures.js'
import { findNearbyOccurrences } from '../src/scenarios/scenario-ground-truth.js'
import { isoDateToCgeDate, isValidCalendarDate } from '../src/utils/temporal.js'

const CGE_DELAY_MS = 2_500
const SAO_PAULO_CENTER = { lat: -23.5505, lon: -46.6333 }
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive'

const archiveDailySchema = z.object({
  daily: z.object({
    time: z.array(z.string()),
    precipitation_sum: z.array(z.number().nullable()),
  }),
})

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

function assertIsoDate(value: string | undefined, flag: string): string {
  if (!value || !isValidCalendarDate(value)) {
    throw new Error(`${flag} deve ser uma data YYYY-MM-DD válida`)
  }
  return value
}

function listDates(fromIso: string, toIso: string): string[] {
  const dates: string[] = []
  for (let ms = Date.parse(`${fromIso}T12:00:00Z`); ms <= Date.parse(`${toIso}T12:00:00Z`); ms += 86_400_000) {
    dates.push(new Date(ms).toISOString().slice(0, 10))
  }
  return dates
}

async function fetchCityDailyRain(fromIso: string, toIso: string): Promise<Map<string, number | null>> {
  const url = new URL(ARCHIVE_URL)
  url.searchParams.set('latitude', String(SAO_PAULO_CENTER.lat))
  url.searchParams.set('longitude', String(SAO_PAULO_CENTER.lon))
  url.searchParams.set('start_date', fromIso)
  url.searchParams.set('end_date', toIso)
  url.searchParams.set('daily', 'precipitation_sum')
  url.searchParams.set('timezone', 'America/Sao_Paulo')

  const response = await fetch(url, { signal: AbortSignal.timeout(env.HTTP_TIMEOUT_MS * 3) })
  if (!response.ok) {
    throw new Error(`Open-Meteo archive respondeu HTTP ${response.status}`)
  }
  const payload = archiveDailySchema.parse(await response.json())
  return new Map(payload.daily.time.map((day, index) => [day, payload.daily.precipitation_sum[index] ?? null]))
}

async function fetchCgeDay(pages: CgeSpPagesClient, dateIso: string): Promise<string> {
  const cgeDate = isoDateToCgeDate(dateIso)
  const html = await pages.fetchFloodingsPage(cgeDate)
  const returnedDate = parseCgeFloodingPageDate(html)
  if (returnedDate !== cgeDate) {
    throw new Error(`CGE devolveu a data ${returnedDate ?? 'desconhecida'} em vez de ${cgeDate}`)
  }
  return html
}

async function scan(fromIso: string, toIso: string): Promise<void> {
  const pages = new CgeSpPagesClient()
  const assets = await new InMemoryOohAssetRepository().listAll()
  const rainByDay = await fetchCityDailyRain(fromIso, toIso)

  writeLine(`data       | chuva Sé (mm) | pontos CGE | ocorrências nas vias dos pontos curados`)
  for (const [index, dateIso] of listDates(fromIso, toIso).entries()) {
    if (index > 0) {
      await sleep(CGE_DELAY_MS)
    }
    try {
      const points = parseCgeFloodingPointsHtml(await fetchCgeDay(pages, dateIso))
      const perAsset = assets
        .map((asset) => ({ id: asset.id, count: findNearbyOccurrences(asset, points).length }))
        .filter((item) => item.count > 0)
        .map((item) => `${item.id}=${item.count}`)
      writeLine(
        `${dateIso} | ${String(rainByDay.get(dateIso) ?? '—').padStart(13)} | ${String(points.length).padStart(10)} | ${perAsset.join(', ')}`,
      )
    } catch (error) {
      writeLine(`${dateIso} | erro: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

async function record(dates: string[]): Promise<void> {
  const pages = new CgeSpPagesClient()
  const forecastProvider = new OpenMeteoForecastProvider()
  const assets = await new InMemoryOohAssetRepository().listAll()

  for (const [index, dateIso] of dates.entries()) {
    if (index > 0) {
      await sleep(CGE_DELAY_MS)
    }
    const cgeHtml = await fetchCgeDay(pages, dateIso)
    const forecastsByAssetId = new Map<string, HistoricalForecastDay>()
    for (const asset of assets) {
      forecastsByAssetId.set(
        asset.id,
        await forecastProvider.getHistoricalHourly(asset.latitude, asset.longitude, dateIso),
      )
    }
    const dir = writeScenarioDayFixture({ dateIso, cgeHtml, forecastsByAssetId })
    writeLine(`${dateIso}: ${parseCgeFloodingPointsHtml(cgeHtml).length} pontos CGE, ${forecastsByAssetId.size} séries Open-Meteo → ${dir}`)
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      scan: { type: 'boolean', default: false },
      from: { type: 'string' },
      to: { type: 'string' },
      date: { type: 'string', multiple: true },
    },
  })

  if (values.scan) {
    await scan(assertIsoDate(values.from, '--from'), assertIsoDate(values.to, '--to'))
    return
  }

  const dates = (values.date ?? []).map((date) => assertIsoDate(date, '--date'))
  if (dates.length === 0) {
    throw new Error('Use --scan --from=... --to=... ou --date=YYYY-MM-DD (repetível)')
  }
  await record(dates)
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
