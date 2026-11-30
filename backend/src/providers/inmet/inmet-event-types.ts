/**
 * Pertinência dos avisos INMET (B-03, critério C3 do docs/06): só contam para o risco de
 * alagamento os eventos ligados a chuva. Baixa umidade, onda de calor, declínio de temperatura,
 * geada e ventos (vendaval) ficam de fora, mesmo em grau "Perigo".
 *
 * O INMET publica o tipo do evento em `descricao` (ex.: "Chuvas Intensas", "Acumulado de Chuva",
 * "Tempestade", "Baixa Umidade", "Onda de Calor", "Vendaval").
 */
const RAIN_RELATED_EVENT_PATTERNS: readonly RegExp[] = [
  /\bCHUVA/,
  /\bTEMPESTADE/,
  /\bALAGAMENTO/,
  /\bINUNDACAO/,
  /\bENXURRADA/,
]

function normalizeEventText(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase()
}

/** Indica se o tipo de evento de um aviso INMET está relacionado a chuva ou alagamento. */
export function isRainRelatedInmetEvent(title: string): boolean {
  const normalized = normalizeEventText(title)
  return RAIN_RELATED_EVENT_PATTERNS.some((pattern) => pattern.test(normalized))
}

const INMET_DATE_TIME_REGEX = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/

/**
 * Converte `inicio`/`fim` do INMET ("YYYY-MM-DD HH:mm", horário de Brasília) em epoch ms.
 * São Paulo não tem horário de verão desde 2019, então o offset é fixo em -03:00.
 * Devolve `null` quando o texto não é legível.
 */
export function parseInmetDateTime(value: string): number | null {
  const match = INMET_DATE_TIME_REGEX.exec(value.trim())
  if (!match) {
    return null
  }
  const [, year, month, day, hour, minute] = match
  const epochMs = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:00-03:00`)
  return Number.isNaN(epochMs) ? null : epochMs
}
