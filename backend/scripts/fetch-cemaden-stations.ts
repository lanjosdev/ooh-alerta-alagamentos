/**
 * Gera o catálogo dos pluviômetros do CEMADEN na capital, com coordenadas (B-48).
 *
 * O JSON das leituras (`getJson2.php`) não traz coordenadas. Elas vêm da camada de
 * pluviômetros do mapa interativo do CEMADEN (`/dados/311_24.json`, em JSONP), lida uma vez.
 * Rode de novo quando o CEMADEN instalar ou remover postos (o coletor avisa postos fora do
 * catálogo na mensagem de cada execução).
 *
 *   npm run cemaden:stations
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { env } from '../src/env.js'
import { SAO_PAULO_IBGE_CODE } from '../src/providers/cge-sp/cge-sp-stations.js'

const LAYER_URL = 'https://resources.cemaden.gov.br/dados/311_24.json'
const OUTPUT_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'providers',
  'cemaden',
  'cemaden-stations.ts',
)

const layerSchema = z
  .array(
    z.object({
      atualizado: z.string(),
      estacao: z.array(
        z.object({
          idestacao: z.number(),
          codestacao: z.string(),
          codibge: z.number(),
          nomeestacao: z.string(),
          latitude: z.number(),
          longitude: z.number(),
          tipoestacao: z.string(),
        }),
      ),
    }),
  )
  .min(1)

function writeLine(text = ''): void {
  process.stdout.write(`${text}\n`)
}

/** Remove o invólucro JSONP (`estacoes(...)`). */
function unwrapJsonp(text: string): string {
  const trimmed = text.trim()
  const start = trimmed.indexOf('(')
  const end = trimmed.lastIndexOf(')')
  return start >= 0 && end > start ? trimmed.slice(start + 1, end) : trimmed
}

async function main(): Promise<void> {
  const response = await fetch(LAYER_URL, { signal: AbortSignal.timeout(env.HTTP_TIMEOUT_MS * 4) })
  if (!response.ok) {
    throw new Error(`CEMADEN respondeu HTTP ${response.status}`)
  }
  const [layer] = layerSchema.parse(JSON.parse(unwrapJsonp(await response.text())))
  const stations = layer.estacao
    .filter((station) => String(station.codibge) === SAO_PAULO_IBGE_CODE)
    .map((station) => ({
      id: String(station.idestacao),
      code: station.codestacao.trim(),
      name: station.nomeestacao.trim(),
      latitude: station.latitude,
      longitude: station.longitude,
    }))
    .sort((a, b) => Number(a.id) - Number(b.id))

  if (stations.length === 0) {
    throw new Error('Nenhum pluviômetro da capital na camada do CEMADEN')
  }

  const entries = stations
    .map(
      (station) =>
        `  { id: '${station.id}', code: '${station.code}', name: ${JSON.stringify(station.name)}, latitude: ${station.latitude}, longitude: ${station.longitude} },`,
    )
    .join('\n')

  const content = `// Arquivo gerado por \`npm run cemaden:stations\` (scripts/fetch-cemaden-stations.ts). Não edite à mão.
// Fonte: camada de pluviômetros do mapa interativo do CEMADEN (${LAYER_URL}),
// atualizada em ${layer.atualizado}.

export interface CemadenStation {
  /** \`idestacao\` do CEMADEN (o mesmo do JSON de leituras). */
  id: string
  /** \`codestacao\` do CEMADEN. */
  code: string
  name: string
  latitude: number
  longitude: number
}

/** Pluviômetros do CEMADEN na capital (IBGE ${SAO_PAULO_IBGE_CODE}), com coordenadas (B-48). */
export const CEMADEN_SP_STATIONS: readonly CemadenStation[] = [
${entries}
]

export function findCemadenStationById(stationId: string): CemadenStation | null {
  return CEMADEN_SP_STATIONS.find((station) => station.id === stationId) ?? null
}
`

  writeFileSync(OUTPUT_PATH, content, 'utf8')
  writeLine(`${stations.length} pluviômetros da capital gravados em ${OUTPUT_PATH}`)
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
