import { env } from '../../env.js'

export const DEFAULT_CGE_SP_BASE_URL = 'https://www.cgesp.org/v3'

export interface CgeSpPagesClientOptions {
  fetchFn?: typeof fetch
  timeoutMs?: number
  baseUrl?: string
}

/** Decodifica o HTML respeitando o charset do `Content-Type` (com fallback para UTF-8). */
export async function decodeResponseHtml(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') ?? ''
  const charsetMatch = /charset=([^\s;]+)/i.exec(contentType)
  const charset = charsetMatch?.[1]?.trim().toLowerCase() ?? 'utf-8'
  const buffer = await response.arrayBuffer()

  try {
    return new TextDecoder(charset).decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

/**
 * Cliente das páginas cruas do CGE-SP. Usado pelo provedor ao vivo (que só precisa do parse)
 * e pelo coletor da temporada (que guarda o HTML bruto).
 */
export class CgeSpPagesClient {
  private readonly fetchFn: typeof fetch
  private readonly timeoutMs: number
  private readonly baseUrl: string

  constructor(options: CgeSpPagesClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch
    this.timeoutMs = options.timeoutMs ?? env.HTTP_TIMEOUT_MS
    this.baseUrl = (options.baseUrl ?? DEFAULT_CGE_SP_BASE_URL).replace(/\/$/, '')
  }

  /** `alagamentos.jsp` do dia corrente ou, com `cgeDate` (DD/MM/AAAA), de um dia passado. */
  fetchFloodingsPage(cgeDate?: string): Promise<string> {
    const path = cgeDate
      ? `/alagamentos.jsp?dataBusca=${encodeURIComponent(cgeDate)}&enviaBusca=Buscar`
      : '/alagamentos.jsp'
    return this.fetchHtml(path, 'CGE-SP alagamentos')
  }

  fetchStationPage(stationId: string): Promise<string> {
    return this.fetchHtml(`/estacao.jsp?POSTO=${encodeURIComponent(stationId)}`, 'CGE-SP estação')
  }

  fetchStationListPage(): Promise<string> {
    return this.fetchHtml('/estacoes-meteorologicas.jsp', 'CGE-SP lista de estações')
  }

  private async fetchHtml(path: string, label: string): Promise<string> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(this.timeoutMs),
    })

    if (!response.ok) {
      throw new Error(`${label} respondeu HTTP ${response.status}`)
    }

    return decodeResponseHtml(response)
  }
}
