import { describe, expect, it } from 'vitest'
import { formatCoordinates, parseCoordinatesInput } from './coordinates'

describe('parseCoordinatesInput', () => {
  it('lê "lat, lon" com vírgula, ponto e vírgula ou espaço', () => {
    expect(parseCoordinatesInput('-23.5422, -46.5820')).toEqual({
      kind: 'coordinates',
      lat: -23.5422,
      lon: -46.582,
    })
    expect(parseCoordinatesInput('-23.5422;-46.5820')).toMatchObject({ kind: 'coordinates' })
    expect(parseCoordinatesInput('  -23.5422 -46.5820 ')).toMatchObject({ kind: 'coordinates' })
  })

  it('rejeita coordenadas fora da faixa', () => {
    expect(parseCoordinatesInput('-123.5, -46.5')).toMatchObject({ kind: 'invalid' })
    expect(parseCoordinatesInput('-23.5, -246.5')).toMatchObject({ kind: 'invalid' })
  })

  it('deixa texto comum para a busca de endereço', () => {
    expect(parseCoordinatesInput('Avenida Paulista')).toEqual({ kind: 'text' })
    expect(parseCoordinatesInput('Rua 25 de Março, 100')).toEqual({ kind: 'text' })
  })

  it('formata com 6 casas', () => {
    expect(formatCoordinates(-23.5422, -46.582)).toBe('-23.542200, -46.582000')
  })
})
