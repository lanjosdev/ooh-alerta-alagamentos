import { describe, expect, it } from 'vitest'
import {
  anyVariantMatches,
  parseStreetName,
  streetNamesMatchTolerant,
  streetNameVariants,
  tokensAlmostEqual,
} from './street-match.js'

function matches(cge: string, osm: string): boolean {
  return anyVariantMatches(streetNameVariants(cge), streetNameVariants(osm))
}

describe('casamento tolerante de nomes (B-14)', () => {
  it('decompõe tipo e palavras significativas, sem títulos e preposições', () => {
    expect(parseStreetName('PTE ENG ARY TORRES')).toMatchObject({ type: 'PONTE', tokens: ['ARY', 'TORRES'] })
    expect(parseStreetName('PC DA BANDEIRA')).toMatchObject({ type: 'PRACA', tokens: ['BANDEIRA'] })
    expect(parseStreetName('TN JOÃO PAULO II').type).toBe('TUNEL')
  })

  it('tolera uma letra só em palavras longas', () => {
    expect(tokensAlmostEqual('BETING', 'BETHING')).toBe(true)
    expect(tokensAlmostEqual('ROSA', 'ROSE')).toBe(false)
    expect(tokensAlmostEqual('TORRES', 'TORRES')).toBe(true)
  })

  it('casa os casos da amostra que o casamento por nome perdia', () => {
    expect(matches('PTE DO PIQUERI JOELMIR BETING', 'Ponte do Piqueri - Joelmir Bething')).toBe(true)
    expect(matches('PTE ENG ARY TORRES', 'Ponte Engenheiro Ary Torres')).toBe(true)
    expect(matches('R PRES BATISTA PEREIRA', 'Rua Presidente Batista Pereira')).toBe(true)
    expect(matches('AV EMB MACEDO SOARES', 'Avenida Embaixador Macedo Soares')).toBe(true)
  })

  it('separa nomes alternativos e mantém o nome com hífen próprio', () => {
    const variants = streetNameVariants('PTE DA CASA VERDE-JORN.WALTER ABRAHAO').map((v) => v.normalized)
    expect(variants).toContain('PONTE DA CASA VERDE')
    expect(variants.some((name) => name.includes('WALTER ABRAHAO'))).toBe(true)
    expect(matches('AV MUSGO-DE-FLOR', 'Avenida Musgo-de-Flor')).toBe(true)
  })

  it('não casa vias diferentes com uma palavra em comum', () => {
    expect(matches('R PIQUERI', 'Ponte do Piqueri - Joelmir Bething')).toBe(false)
    expect(matches('R GUAPORE', 'Rua Paula Sousa')).toBe(false)
    expect(matches('R MATEUS MASCARENHAS', 'Rua Dom Mateus')).toBe(false)
    expect(matches('R CEL MARIO DE AZEVEDO', 'Rua Tenente Azevedo')).toBe(false)
    expect(matches('R CEL MARIO DE AZEVEDO', 'Rua Santa Maria')).toBe(false)
    expect(matches('AV STO AMARO', 'Avenida Santo Amaro')).toBe(true)
    expect(matches('AV S JOAO', 'Avenida São João')).toBe(true)
    expect(matches('AV JOAO DIAS', 'Avenida São João')).toBe(false)
    expect(
      streetNamesMatchTolerant(parseStreetName('AVENIDA DO ESTADO'), parseStreetName('RUA DO ESTADO')),
    ).toBe(false)
  })

  it('usa os apelidos globais (B-09)', () => {
    expect(matches('AV RADIAL LESTE', 'Avenida Alcântara Machado')).toBe(true)
  })
})
