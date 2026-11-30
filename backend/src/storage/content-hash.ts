import { createHash } from 'node:crypto'

/** Hash SHA-256 (hex) usado para detectar mudança de conteúdo entre cópias de uma fonte. */
export function computeContentHash(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}
