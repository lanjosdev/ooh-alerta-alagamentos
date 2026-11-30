import { z } from 'zod'
import { env } from '../../env.js'

/**
 * JSON público do mapa interativo do CEMADEN, por UF, sem cadastro (B-48, docs/05 §2.1).
 * Traz a última leitura (10 min) e os acumulados de 1 h a 96 h de cada pluviômetro, mas não
 * traz coordenadas: elas vêm do catálogo `cemaden-stations.ts`.
 */
export const CEMADEN_STATIONS_JSON_URL = 'https://resources.cemaden.gov.br/graficos/interativo/getJson2.php'

/** O CEMADEN usa "-" para "sem dado" nos acumulados. */
const optionalMmSchema = z.union([z.number(), z.string()]).transform((value): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  const parsed = Number.parseFloat(value.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
})

const cemadenRawStationSchema = z.object({
  idestacao: z.union([z.number(), z.string()]).transform(String),
  uf: z.string(),
  codibge: z.union([z.number(), z.string()]).transform(String),
  cidade: z.string(),
  nomeestacao: z.string().transform((value) => value.trim()),
  ultimovalor: optionalMmSchema,
  datahoraUltimovalor: z.string(),
  acc1hr: optionalMmSchema,
  acc3hr: optionalMmSchema,
  acc6hr: optionalMmSchema,
  acc12hr: optionalMmSchema,
  acc24hr: optionalMmSchema,
  acc48hr: optionalMmSchema,
  acc72hr: optionalMmSchema,
  acc96hr: optionalMmSchema,
})

const cemadenResponseSchema = z.array(z.unknown())

/** Leitura de um pluviômetro do CEMADEN como publicada no JSON. */
export interface CemadenStationReading {
  stationId: string
  ibgeCode: string
  stationName: string
  /** Horário da medição (ISO-8601, UTC); null quando o texto não é legível. */
  measuredAt: string | null
  /** Chuva da última leitura (janela de 10 min), em mm. */
  lastValueMm: number | null
  acc1hMm: number | null
  acc3hMm: number | null
  acc6hMm: number | null
  acc12hMm: number | null
  acc24hMm: number | null
  acc48hMm: number | null
  acc72hMm: number | null
  acc96hMm: number | null
}

const CEMADEN_DATE_TIME_REGEX = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})\s+(\d{2}):(\d{2})$/

/**
 * Converte `datahoraUltimovalor` ("DD/MM/AA HH:mm") em ISO-8601. O CEMADEN publica em **UTC**:
 * a leitura de 17:20 em São Paulo aparece como "20:20" (conferido em 30/11/2026 contra o
 * `atualizado ... UTC` do mapa interativo).
 */
export function parseCemadenDateTime(value: string): string | null {
  const match = CEMADEN_DATE_TIME_REGEX.exec(value.trim())
  if (!match) {
    return null
  }
  const [, day, month, rawYear, hour, minute] = match
  const year = rawYear.length === 2 ? `20${rawYear}` : rawYear
  const epochMs = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:00Z`)
  return Number.isNaN(epochMs) ? null : new Date(epochMs).toISOString()
}

/**
 * Valida a resposta e converte cada posto. Registros malformados são descartados um a um,
 * para que um posto com formato inesperado não derrube a coleta dos demais.
 */
export function parseCemadenStationsJson(payload: unknown): {
  readings: CemadenStationReading[]
  invalidCount: number
} {
  const rows = cemadenResponseSchema.parse(payload)
  const readings: CemadenStationReading[] = []
  let invalidCount = 0

  for (const row of rows) {
    const parsed = cemadenRawStationSchema.safeParse(row)
    if (!parsed.success) {
      invalidCount += 1
      continue
    }
    const raw = parsed.data
    readings.push({
      stationId: raw.idestacao,
      ibgeCode: raw.codibge,
      stationName: raw.nomeestacao,
      measuredAt: parseCemadenDateTime(raw.datahoraUltimovalor),
      lastValueMm: raw.ultimovalor,
      acc1hMm: raw.acc1hr,
      acc3hMm: raw.acc3hr,
      acc6hMm: raw.acc6hr,
      acc12hMm: raw.acc12hr,
      acc24hMm: raw.acc24hr,
      acc48hMm: raw.acc48hr,
      acc72hMm: raw.acc72hr,
      acc96hMm: raw.acc96hr,
    })
  }

  return { readings, invalidCount }
}

export interface CemadenClientOptions {
  fetchFn?: typeof fetch
  timeoutMs?: number
  url?: string
}

export class CemadenClient {
  private readonly fetchFn: typeof fetch
  private readonly timeoutMs: number
  private readonly url: string

  constructor(options: CemadenClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch
    this.timeoutMs = options.timeoutMs ?? env.HTTP_TIMEOUT_MS
    this.url = options.url ?? CEMADEN_STATIONS_JSON_URL
  }

  /** Leituras de todos os pluviômetros da UF. O servidor responde `text/html`, mas o corpo é JSON. */
  async fetchStateReadings(uf: string = 'SP'): Promise<{
    readings: CemadenStationReading[]
    invalidCount: number
  }> {
    const response = await this.fetchFn(`${this.url}?uf=${encodeURIComponent(uf)}`, {
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    if (!response.ok) {
      throw new Error(`CEMADEN respondeu HTTP ${response.status}`)
    }
    const text = await response.text()
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('CEMADEN devolveu um corpo que não é JSON')
    }
    return parseCemadenStationsJson(payload)
  }
}
