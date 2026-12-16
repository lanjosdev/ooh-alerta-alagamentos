import { z } from 'zod'
import { successResponseSchema } from './common.js'

export const simulationModeSchema = z.enum([
  'normal',
  'attention',
  'alert',
  'critical',
  // Por trecho (B-45): só na cena (assetId, clique preparado ou coordenada de ponto preparado).
  'probable-target',
  'probable-neighbor',
  'confirmed-impassable-target',
  'confirmed-neighbor-outside-radius',
  // B-25: casos da matriz de títulos da etapa 5 (DEC-14 revista).
  'confirmed-passable-target',
  'confirmed-impassable-neighbor',
  'probable-target-with-outside-occurrence',
])

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD')

export const timeHmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora deve estar no formato HH:MM')

export const cgeDateSchema = z
  .string()
  .regex(/^\d{2}\/\d{2}\/\d{4}$/, 'Data deve estar no formato DD/MM/AAAA')

export const regionIdParamsSchema = z.object({
  regionId: z.string().trim().min(1),
})

export const regionAlertQuerySchema = z.object({
  date: isoDateSchema.optional(),
  time: timeHmSchema.optional(),
  cgeDate: cgeDateSchema.optional(),
  simulate: simulationModeSchema.optional(),
})

export const cityOverviewQuerySchema = z.object({
  zone: z.string().trim().min(1).optional(),
  ibgeCode: z.string().trim().min(1).optional(),
  date: isoDateSchema.optional(),
  time: timeHmSchema.optional(),
  cgeDate: cgeDateSchema.optional(),
  simulate: simulationModeSchema.optional(),
})

function coordinateSchema(min: number, max: number) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().finite().min(min).max(max),
  )
}

export const coordinatesAlertQuerySchema = z.object({
  lat: coordinateSchema(-90, 90),
  lon: coordinateSchema(-180, 180),
  date: isoDateSchema.optional(),
  time: timeHmSchema.optional(),
  cgeDate: cgeDateSchema.optional(),
  simulate: simulationModeSchema.optional(),
})

function forbidReplayParamsOnRss(
  val: { date?: unknown; time?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (val.date !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['date'],
      message: 'Parâmetro date não é permitido em feeds XML/RSS',
    })
  }
  if (val.time !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['time'],
      message: 'Parâmetro time não é permitido em feeds XML/RSS',
    })
  }
}

export const rssRegionAlertQuerySchema = z
  .object({
    cgeDate: cgeDateSchema.optional(),
    simulate: simulationModeSchema.optional(),
    date: z.string().optional(),
    time: z.string().optional(),
  })
  .superRefine(forbidReplayParamsOnRss)

export const rssCityOverviewQuerySchema = z
  .object({
    zone: z.string().trim().min(1).optional(),
    ibgeCode: z.string().trim().min(1).optional(),
    cgeDate: cgeDateSchema.optional(),
    simulate: simulationModeSchema.optional(),
    date: z.string().optional(),
    time: z.string().optional(),
  })
  .superRefine(forbidReplayParamsOnRss)

export const rssCoordinatesAlertQuerySchema = z
  .object({
    lat: coordinateSchema(-90, 90),
    lon: coordinateSchema(-180, 180),
    cgeDate: cgeDateSchema.optional(),
    simulate: simulationModeSchema.optional(),
    date: z.string().optional(),
    time: z.string().optional(),
  })
  .superRefine(forbidReplayParamsOnRss)

export const severityLevelSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
])
export const severityLabelSchema = z.enum(['NORMAL', 'ATENCAO', 'ALERTA', 'CRITICO'])

export const temporalContextSchema = z.object({
  mode: z.enum(['realtime', 'historical', 'simulated']),
  date: z.string().nullable(),
  time: z.string().nullable(),
  resolvedTime: z.string().nullable(),
  referenceAt: z.string(),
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

const hourlyRainPointSchema = z.object({
  time: z.string(),
  precipitationProbabilityPercent: z.number(),
  precipitationMm: z.number(),
  weatherCode: z.number(),
})

const regionForecastSchema = z.object({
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

const officialWeatherAlertSchema = z.object({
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
  inEffect: z.boolean(),
  rainRelated: z.boolean(),
  countsForRisk: z.boolean(),
})

const floodingPointSchema = z.object({
  zone: z.string(),
  neighborhood: z.string(),
  street: z.string(),
  direction: z.string().nullable(),
  reference: z.string().nullable(),
  timeWindow: z.string().nullable(),
  status: z.enum([
    'ativo-transitavel',
    'ativo-intransitavel',
    'inativo-transitavel',
    'inativo-intransitavel',
  ]),
  active: z.boolean(),
  passable: z.boolean(),
})

/** Coordenada `[lon, lat]`. */
const coordPairSchema = z.tuple([z.number(), z.number()])

/** Ocorrência localizada na área da cena, com o efeito no nível (B-18/B-19, DEC-11). */
const locatedFloodingPointSchema = floodingPointSchema.extend({
  location: z.object({
    quality: z.enum(['trecho', 'aproximada', 'fora_do_piloto']),
    distanceMeters: z.number().nullable(),
    segmentIds: z.array(z.string()),
    ceiling: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    effect: z.enum(['eleva', 'atencao', 'tecnica']),
    validity: z.enum(['vigente', 'prazo_esgotado', 'rebaixado']),
    // B-25: posição para o marcador e o indicador fora do quadro; null sem posição.
    withinRadius: z.boolean().nullable(),
    visible: z.boolean().nullable(),
    position: coordPairSchema.nullable(),
    bearingDegrees: z.number().min(0).max(360).nullable(),
  }),
})

/** Trecho provável (B-23): crônico com observação local ativa. */
const probableSegmentSchema = z.object({
  segmentId: z.string(),
  streetName: z.string(),
  distanceMeters: z.number(),
  withinRadius: z.boolean(),
  onTarget: z.boolean(),
  floodDays5y: z.number().int().min(0),
  stationId: z.string(),
})

const stationRainfallSchema = z.object({
  stationId: z.string(),
  stationName: z.string().nullable(),
  currentPeriodMm: z.number().nullable(),
  previousPeriodMm: z.number().nullable(),
  recentDeltaMm: z.number().nullable(),
  resetTime: z.string().nullable(),
  temperatureC: z.number().nullable(),
  humidityPercent: z.number().nullable(),
})

const stationObservationSchema = z.object({
  stationId: z.string(),
  stationName: z.string().nullable(),
  network: z.enum(['cge', 'cemaden']),
  distanceMeters: z.number(),
  intensityMmPerHour: z.number().nullable(),
  effectiveMmPerHour: z.number().nullable(),
  quarantined: z.boolean(),
  stableLevel: z.union([z.literal(0), z.literal(1)]),
  readAt: z.string().nullable(),
})

export const evidenceOriginSchema = z.enum(['previsao', 'observacao', 'provavel', 'confirmado'])

/** Motivo da cena (B-20): o que decidiu o nível e a via citada no texto. */
export const sceneDriverSchema = z.object({
  kind: z.enum([
    'ocorrencia',
    'ocorrencia_fora_do_raio',
    'ocorrencia_aproximada',
    'provavel',
    'chuva_intensa',
    'chuva_agora',
    'previsao',
    'sem_risco',
  ]),
  streetName: z.string().nullable(),
  otherStreetsCount: z.number().int().min(0),
  locationQuality: z.enum(['trecho', 'aproximada']).nullable(),
  distanceMeters: z.number().nullable(),
  neighborhood: z.string().nullable(),
  startedAt: z.string().nullable(),
  passable: z.boolean().nullable(),
  /** B-25: a via citada é a via alvo ("nesta via"). */
  onTarget: z.boolean(),
  /** B-25: a posição citada está a até o raio; null sem posição. */
  withinRadius: z.boolean().nullable(),
})

/** Ocorrência visível que só garante ATENÇÃO, mesmo com a chuva decidindo o nível (B-25). */
export const visibleOccurrenceSchema = z.object({
  streetName: z.string(),
  otherStreetsCount: z.number().int().min(0),
  distanceMeters: z.number().nullable(),
  startedAt: z.string().nullable(),
  passable: z.boolean(),
  onTarget: z.boolean(),
  withinRadius: z.boolean().nullable(),
})

export const sceneSignalsSchema = z.object({
  model: z.boolean(),
  localObservation: z.boolean(),
})

export const sourceExecutionStatusSchema = z.object({
  provider: z.string(),
  status: z.enum(['ok', 'stale', 'error', 'skipped']),
  cached: z.boolean(),
  stale: z.boolean(),
  fetchedAt: z.string().nullable(),
  error: z.string().nullable(),
})

export const oohAlertDecisionSchema = z.object({
  evaluatedAt: z.string(),
  temporal: temporalContextSchema,
  location: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    ibgeCode: z.string().nullable(),
    zone: z.string().nullable(),
    latitude: z.number(),
    longitude: z.number(),
    cgeStationId: z.string().nullable(),
    cgeStationName: z.string().nullable(),
    historicalRiskWeight: z.number(),
  }),
  triggerOverride: z.boolean(),
  severityLevel: severityLevelSchema,
  severityLabel: severityLabelSchema,
  riskScore: z.number(),
  simulated: z.boolean(),
  reasons: z.array(z.string()),
  evidenceOrigin: evidenceOriginSchema.nullable(),
  sceneDriver: sceneDriverSchema,
  visibleOccurrence: visibleOccurrenceSchema.nullable(),
  signals: sceneSignalsSchema,
  display: z.object({
    headline: z.string(),
    message: z.string(),
    subtext: z.string(),
  }),
  forecast: regionForecastSchema.nullable(),
  officialAlerts: z.array(officialWeatherAlertSchema),
  flooding: z.object({
    cgeDate: z.string().nullable(),
    activeInZoneCount: z.number().int(),
    impassableInZoneCount: z.number().int(),
    passableInZoneCount: z.number().int(),
    pointsInZone: z.array(floodingPointSchema),
    nearbyPoints: z.array(floodingPointSchema),
    locatedPoints: z.array(locatedFloodingPointSchema),
    probableSegments: z.array(probableSegmentSchema),
    nearbyActiveCount: z.number().int(),
    nearbyImpassableCount: z.number().int(),
    stationRainfall: stationRainfallSchema.nullable(),
    stationObservation: stationObservationSchema.nullable(),
  }),
  coverage: z.object({
    prepared: z.boolean(),
    pilotHistory: z.boolean(),
    stationWithinRadius: z.boolean(),
    cemadenWithinRadius: z.boolean(),
  }),
  sources: z.object({
    forecast: sourceExecutionStatusSchema,
    officialAlerts: sourceExecutionStatusSchema,
    floodingMonitor: sourceExecutionStatusSchema,
  }),
})

export const singleAlertResponseSchema = successResponseSchema(oohAlertDecisionSchema)

export const cityOverviewResponseSchema = successResponseSchema(
  z.object({
    generatedAt: z.string(),
    summary: z.object({
      totalRegions: z.number().int(),
      overrideActiveCount: z.number().int(),
      highestSeverityLevel: severityLevelSchema,
      highestSeverityLabel: severityLabelSchema,
      countsBySeverity: z.object({
        NORMAL: z.number().int(),
        ATENCAO: z.number().int(),
        ALERTA: z.number().int(),
        CRITICO: z.number().int(),
      }),
    }),
    regions: z.array(oohAlertDecisionSchema),
  }),
)
