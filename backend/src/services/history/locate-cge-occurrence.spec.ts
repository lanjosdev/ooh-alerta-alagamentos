import { beforeAll, describe, expect, it } from 'vitest'
import { readCuratedPointsV2 } from '../../repositories/seed/curated-points-v2.js'
import type { OohAsset } from '../../repositories/ooh-asset-repository.js'
import { getDistanceInMeters } from '../../utils/location.js'
import { classifyCgeReference } from './cge-reference.js'
import { buildCuratedLocationIndex } from './curated-occurrence-locations.js'
import { locateCgeOccurrence, PilotRoadIndex } from './locate-cge-occurrence.js'

let assets: readonly OohAsset[]
let index: PilotRoadIndex

beforeAll(() => {
  assets = readCuratedPointsV2()
  index = new PilotRoadIndex(assets)
})

function distanceToAsset(assetId: string, latitude: number | null, longitude: number | null): number {
  const asset = assets.find((item) => item.id === assetId)
  if (!asset || latitude === null || longitude === null) {
    throw new Error('sem posição')
  }
  return getDistanceInMeters(asset.latitude, asset.longitude, latitude, longitude)
}

describe('classifyCgeReference', () => {
  it('separa via, número, meio do túnel e texto livre', () => {
    expect(classifyCgeReference('R PRES BATISTA PEREIRA')).toBe('via')
    expect(classifyCgeReference('PTE EUSEBIO MATOSO')).toBe('via')
    expect(classifyCgeReference('ALTURA DO N. 1209')).toBe('numero')
    expect(classifyCgeReference('683')).toBe('numero')
    expect(classifyCgeReference('ALT. Nº1')).toBe('numero')
    expect(classifyCgeReference('MEIO DO MESMO')).toBe('meio')
    expect(classifyCgeReference('PROX. METRO TATUAPE')).toBe('texto')
    expect(classifyCgeReference(null)).toBe('vazia')
  })
})

describe('locateCgeOccurrence (DEC-19, geometria real dos 7 pontos)', () => {
  it('posiciona o cruzamento Av. do Estado × R. Pres. Batista Pereira a ~12 m do ponto', () => {
    const location = locateCgeOccurrence(
      { zone: 'Zona Sudeste', street: 'AV DO ESTADO', reference: 'R PRES BATISTA PEREIRA' },
      index,
    )
    expect(location).toMatchObject({ quality: 'trecho', method: 'cruzamento', reason: null })
    expect(location.pointIds).toContain('av-do-estado')
    expect(distanceToAsset('av-do-estado', location.latitude, location.longitude)).toBeLessThan(30)
  })

  it('casa a Ponte do Piqueri apesar da grafia do OSM ("Bething")', () => {
    const location = locateCgeOccurrence(
      { zone: 'Zona Oeste', street: 'AV EMB MACEDO SOARES', reference: 'PTE DO PIQUERI JOELMIR BETING' },
      index,
    )
    expect(location.quality).toBe('trecho')
    expect(distanceToAsset('marginal-tiete-lapa', location.latitude, location.longitude)).toBeLessThan(300)
  })

  it('marca como fora do piloto a referência que está em outra parte da via', () => {
    const location = locateCgeOccurrence(
      { zone: 'Zona Oeste', street: 'MARGINAL PINHEIROS INTCB', reference: 'PTE EUSEBIO MATOSO' },
      index,
    )
    expect(location).toMatchObject({ quality: 'fora_do_piloto', reason: 'referencia-fora-da-area', pointIds: [] })
  })

  it('marca como fora do piloto o cruzamento que fica fora da área, mesmo com as duas vias nela', () => {
    const location = locateCgeOccurrence(
      { zone: 'Centro', street: 'R DA CONSOLACAO', reference: 'AV PAULISTA' },
      index,
    )
    expect(location).toMatchObject({ quality: 'fora_do_piloto', reason: 'cruzamento-fora-da-area' })
  })

  it('marca como fora do piloto a via que não está em nenhuma área', () => {
    const location = locateCgeOccurrence(
      { zone: 'Zona Leste', street: 'R INEXISTENTE DO TESTE', reference: 'R OUTRA' },
      index,
    )
    expect(location.reason).toBe('via-fora-das-areas')
  })

  it('deixa aproximada a referência por número, sem posição', () => {
    const location = locateCgeOccurrence(
      { zone: 'Zona Sudeste', street: 'AV DO ESTADO', reference: 'ALTURA DO N. 5000' },
      index,
    )
    expect(location).toMatchObject({
      quality: 'aproximada',
      reason: 'referencia-numero',
      latitude: null,
      longitude: null,
    })
    expect(location.pointIds).toContain('av-do-estado')
  })

  it('aceita o cruzamento resolvido na geometria mesmo com outra zona do CGE (v3)', () => {
    const location = locateCgeOccurrence(
      { zone: 'Centro', street: 'R PRES BATISTA PEREIRA', reference: 'AV DO ESTADO' },
      index,
    )
    expect(location).toMatchObject({ quality: 'trecho', method: 'cruzamento' })
    expect(location.pointIds).toEqual(['av-do-estado'])
    expect(distanceToAsset('av-do-estado', location.latitude, location.longitude)).toBeLessThan(30)
  })

  it('fora da zona do CGE, sem cruzamento, a ocorrência não entra no ponto', () => {
    const byNumber = locateCgeOccurrence(
      { zone: 'Zona Norte', street: 'AV DO ESTADO', reference: 'ALTURA DO N. 5000' },
      index,
    )
    expect(byNumber).toMatchObject({ quality: 'fora_do_piloto', pointIds: [] })
    const elsewhere = locateCgeOccurrence(
      { zone: 'Zona Norte', street: 'AV DO ESTADO', reference: 'R GUAPORE' },
      index,
    )
    expect(elsewhere.quality).toBe('fora_do_piloto')
  })

  it('aplica a tabela curada (troca de referência)', () => {
    const curated = buildCuratedLocationIndex([
      {
        street: 'AV DO ESTADO',
        reference: 'PROX AO VIADUTO',
        resolution: { kind: 'referencia', referenceStreet: 'R PRES BATISTA PEREIRA' },
        note: 'teste',
      },
    ])
    const location = locateCgeOccurrence(
      { zone: 'Zona Sudeste', street: 'AV DO ESTADO', reference: 'PROX AO VIADUTO' },
      index,
      curated,
    )
    expect(location).toMatchObject({ quality: 'trecho', method: 'tabela-curada' })
  })
})
