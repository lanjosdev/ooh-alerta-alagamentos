// Copia para `build/` os arquivos de dados lidos em tempo de execução (o `tsc` só emite .js).
import { cpSync, mkdirSync } from 'node:fs'

const ASSETS = [['src/repositories/seed/curated-points-v2.json.gz', 'build/repositories/seed/curated-points-v2.json.gz']]

for (const [from, to] of ASSETS) {
  mkdirSync(to.slice(0, to.lastIndexOf('/')), { recursive: true })
  cpSync(from, to)
}
