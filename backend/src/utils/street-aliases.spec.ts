import { describe, expect, it } from 'vitest'
import { expandStreetAliases, resolveStreetCorridorKey } from './street-aliases.js'

describe('expandStreetAliases', () => {
  it('expande um nome para o grupo de apelidos, com o próprio nome primeiro', () => {
    expect(expandStreetAliases('Avenida das Nações Unidas')).toEqual([
      'AVENIDA DAS NACOES UNIDAS',
      'MARGINAL PINHEIROS',
      'AVENIDA MAGALHAES DE CASTRO',
    ])
  })

  it('reconhece pistas e títulos já normalizados', () => {
    // `EMBAIXADOR` é título e sai na normalização.
    expect(expandStreetAliases('Marginal Tietê (Expressa)')).toContain('AVENIDA MACEDO SOARES')
    expect(expandStreetAliases('Av. Jornalista Roberto Marinho')).toContain(
      'AVENIDA AGUAS ESPRAIADAS',
    )
    expect(expandStreetAliases('AV AGUA ESPRAIADA')).toContain('AVENIDA ROBERTO MARINHO')
  })

  it('devolve só o nome normalizado quando não há grupo, e nada para nome vazio', () => {
    expect(expandStreetAliases('Rua Augusta')).toEqual(['RUA AUGUSTA'])
    expect(expandStreetAliases('  ')).toEqual([])
  })
})

describe('resolveStreetCorridorKey', () => {
  it('dá a mesma chave para pistas e apelidos do mesmo corredor', () => {
    const key = resolveStreetCorridorKey('Marginal Tietê (Central)')
    expect(resolveStreetCorridorKey('Avenida Otaviano Alves de Lima')).toBe(key)
    expect(resolveStreetCorridorKey('Avenida Embaixador Macedo Soares (Local)')).toBe(key)
    expect(resolveStreetCorridorKey('Avenida Alcântara Machado')).toBe(
      resolveStreetCorridorKey('Radial Leste'),
    )
  })

  it('usa o nome normalizado fora da tabela', () => {
    expect(resolveStreetCorridorKey('Avenida Vinte e Três de Maio')).toBe('AVENIDA 23 DE MAIO')
  })
})
