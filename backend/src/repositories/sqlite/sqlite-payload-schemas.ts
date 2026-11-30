import { z } from 'zod'

/** Schemas usados para reidratar com tipo os payloads JSON guardados no SQLite. */

export const floodingPointStatusSchema = z.enum([
  'ativo-transitavel',
  'ativo-intransitavel',
  'inativo-transitavel',
  'inativo-intransitavel',
])

export const jsonObjectSchema = z.record(z.string(), z.unknown())

export const officialWeatherAlertSchema = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
  severity: z.string(),
  severityRank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  colorHex: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  risks: z.array(z.string()),
  instructions: z.array(z.string()),
  matchedBy: z.array(z.enum(['ibge', 'polygon'])),
})

const hourlyRainPointSchema = z.object({
  time: z.string(),
  precipitationProbabilityPercent: z.number(),
  precipitationMm: z.number(),
  weatherCode: z.number(),
})

const currentWeatherSchema = z.object({
  observedAt: z.string(),
  temperatureC: z.number().nullable(),
  humidityPercent: z.number().nullable(),
  precipitationMm: z.number(),
  rainMm: z.number(),
  weatherCode: z.number(),
  isDay: z.boolean(),
  isRaining: z.boolean(),
})

export const regionForecastSchema = z.object({
  provider: z.string(),
  gridLatitude: z.number(),
  gridLongitude: z.number(),
  timezone: z.string(),
  current: currentWeatherSchema.nullable(),
  maxRainProbabilityNext2hPercent: z.number(),
  expectedRainNext2hMm: z.number(),
  peakRainIntensityNext2hMmPerHour: z.number(),
  maxRainProbabilityNext6hPercent: z.number(),
  expectedRainNext6hMm: z.number(),
  hourly: z.array(hourlyRainPointSchema),
})

/** Faz `JSON.parse` e valida o resultado, sem nunca expor `any`. */
export function parseJsonColumn<T>(raw: string, schema: z.ZodType<T>): T {
  const parsed: unknown = JSON.parse(raw)
  return schema.parse(parsed)
}
