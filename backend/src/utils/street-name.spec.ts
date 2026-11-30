import { describe, expect, it } from 'vitest'
import { collectSceneStreetNames, normalizeStreetName, streetsMatch } from './street-name.js'

describe('normalizeStreetName — números por extenso (B-09)', () => {
  it.each([
    ['Avenida Vinte e Três de Maio', 'AVENIDA 23 DE MAIO'],
    ['AV 23 DE MAIO', 'AVENIDA 23 DE MAIO'],
    ['Av. Nove de Julho', 'AVENIDA 9 DE JULHO'],
    ['Rua Sete de Setembro', 'RUA 7 DE SETEMBRO'],
    ['Rua Vinte Três', 'RUA 23'],
    ['Rua Cento e Dez', 'RUA 110'],
    ['Rua Duzentos e Vinte e Três', 'RUA 223'],
    ['Praça Cem', 'PRACA 100'],
    ['Rua Dois Mil e Quinhentos', 'RUA 2500'],
    ['Rua Mil Novecentos e Trinta e Dois', 'RUA 1932'],
    ['Rua Nove Mil Novecentos e Noventa e Nove', 'RUA 9999'],
  ])('converte "%s" em "%s"', (raw, expected) => {
    expect(normalizeStreetName(raw)).toBe(expected)
  })

  it('não junta números fora da ordem e mantém o conector "E" fora de número', () => {
    expect(normalizeStreetName('Rua Dez Cinco')).toBe('RUA 10 5')
    expect(normalizeStreetName('Rua Três e Maio')).toBe('RUA 3 E MAIO')
    expect(normalizeStreetName('Rua E')).toBe('RUA E')
  })

  it('faz "Av. 23 de Maio" (CGE) casar com "Avenida Vinte e Três de Maio" (OSM)', () => {
    expect(
      streetsMatch(
        normalizeStreetName('AV 23 DE MAIO'),
        normalizeStreetName('Avenida Vinte e Três de Maio'),
      ),
    ).toBe(true)
  })
})

describe('collectSceneStreetNames', () => {
  it('inclui as expansões da tabela global de apelidos', () => {
    const names = collectSceneStreetNames({
      roads: [{ streetName: 'Marginal Pinheiros (Expressa)' }, { streetName: 'Via sem nome' }],
    })
    expect(names).toEqual(
      expect.arrayContaining([
        'MARGINAL PINHEIROS',
        'AVENIDA DAS NACOES UNIDAS',
        'AVENIDA MAGALHAES DE CASTRO',
      ]),
    )
  })

  it('não repete nomes e descarta vazios', () => {
    const names = collectSceneStreetNames({
      roads: [{ streetName: 'Avenida do Estado' }, { streetName: 'AV DO ESTADO' }],
      aliases: ['', 'AVENIDA DO ESTADO'],
    })
    expect(names).toEqual(['AVENIDA DO ESTADO'])
  })
})
