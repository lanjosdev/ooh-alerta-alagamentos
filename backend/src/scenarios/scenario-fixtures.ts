import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { HistoricalForecastDay } from '../providers/forecast-provider.js'

/** Diretório versionado com as fixtures dos cenários de referência (uma pasta por dia). */
export const SCENARIO_FIXTURES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '__fixtures__',
)

const CGE_PAGE_FILENAME = 'cge-alagamentos.html'

const historicalForecastDaySchema = z.object({
  provider: z.string(),
  dateIso: z.string(),
  gridLatitude: z.number(),
  gridLongitude: z.number(),
  timezone: z.string(),
  hourly: z.array(
    z.object({
      time: z.string(),
      precipitationProbabilityPercent: z.number(),
      precipitationMm: z.number(),
      weatherCode: z.number(),
      temperatureC: z.number().nullable(),
      humidityPercent: z.number().nullable(),
      rainMm: z.number(),
      isDay: z.boolean(),
    }),
  ),
})

export interface ScenarioDayFixture {
  dateIso: string
  cgeHtml: string
  forecastsByAssetId: Map<string, HistoricalForecastDay>
}

function dayDir(dateIso: string, baseDir: string): string {
  return path.join(baseDir, dateIso)
}

function forecastFilename(assetId: string): string {
  return `forecast-${assetId}.json`
}

export function readScenarioDayFixture(
  dateIso: string,
  assetIds: readonly string[],
  baseDir: string = SCENARIO_FIXTURES_DIR,
): ScenarioDayFixture {
  const dir = dayDir(dateIso, baseDir)
  const cgeHtml = readFileSync(path.join(dir, CGE_PAGE_FILENAME), 'utf8')
  const forecastsByAssetId = new Map<string, HistoricalForecastDay>()

  for (const assetId of assetIds) {
    const file = path.join(dir, forecastFilename(assetId))
    if (existsSync(file)) {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      forecastsByAssetId.set(assetId, historicalForecastDaySchema.parse(parsed))
    }
  }

  return { dateIso, cgeHtml, forecastsByAssetId }
}

export function writeScenarioDayFixture(
  fixture: ScenarioDayFixture,
  baseDir: string = SCENARIO_FIXTURES_DIR,
): string {
  const dir = dayDir(fixture.dateIso, baseDir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, CGE_PAGE_FILENAME), fixture.cgeHtml, 'utf8')
  for (const [assetId, forecast] of fixture.forecastsByAssetId) {
    writeFileSync(path.join(dir, forecastFilename(assetId)), `${JSON.stringify(forecast, null, 2)}\n`, 'utf8')
  }
  return dir
}
