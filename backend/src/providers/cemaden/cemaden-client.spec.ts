import { describe, expect, it, vi } from 'vitest'
import sample from './__fixtures__/cemaden-getjson2-sp-sample.json' with { type: 'json' }
import { CemadenClient, parseCemadenDateTime, parseCemadenStationsJson } from './cemaden-client.js'
import { CEMADEN_SP_STATIONS, findCemadenStationById } from './cemaden-stations.js'

describe('parseCemadenDateTime', () => {
  it('converte "DD/MM/AA HH:mm" publicado em UTC para ISO-8601', () => {
    expect(parseCemadenDateTime('30/11/26 20:20')).toBe('2026-11-30T20:20:00.000Z')
    expect(parseCemadenDateTime('09/05/2025 16:10')).toBe('2025-05-09T16:10:00.000Z')
    expect(parseCemadenDateTime('')).toBeNull()
    expect(parseCemadenDateTime('ontem')).toBeNull()
  })
})

describe('parseCemadenStationsJson (B-48)', () => {
  it('converte a resposta real, com "-" como sem dado', () => {
    const { readings, invalidCount } = parseCemadenStationsJson(sample)
    expect(invalidCount).toBe(0)
    expect(readings).toHaveLength(4)
    expect(readings[0]).toMatchObject({
      stationId: '3085',
      ibgeCode: '3550308',
      stationName: 'Luz',
      measuredAt: '2026-11-30T20:20:00.000Z',
      acc1hMm: 0.2,
    })
    expect(readings[1]).toMatchObject({ stationId: '3825', acc1hMm: null, acc96hMm: null })
    expect(readings[3].ibgeCode).not.toBe('3550308')
  })

  it('descarta só o registro malformado', () => {
    const { readings, invalidCount } = parseCemadenStationsJson([...sample, { idestacao: 1 }])
    expect(readings).toHaveLength(4)
    expect(invalidCount).toBe(1)
  })
})

describe('CemadenClient', () => {
  it('lê o corpo como JSON mesmo com content-type text/html', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify(sample), {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        }),
    )
    const client = new CemadenClient({ fetchFn, url: 'https://example.test/getJson2.php' })
    const { readings } = await client.fetchStateReadings('SP')
    expect(readings).toHaveLength(4)
    expect(fetchFn).toHaveBeenCalledWith('https://example.test/getJson2.php?uf=SP', expect.anything())
  })

  it('lança erro em HTTP de erro ou corpo que não é JSON', async () => {
    const httpError = new CemadenClient({ fetchFn: vi.fn(async () => new Response('x', { status: 503 })) })
    await expect(httpError.fetchStateReadings()).rejects.toThrow('CEMADEN respondeu HTTP 503')
    const notJson = new CemadenClient({ fetchFn: vi.fn(async () => new Response('<html>', { status: 200 })) })
    await expect(notJson.fetchStateReadings()).rejects.toThrow('não é JSON')
  })
})

describe('CEMADEN_SP_STATIONS', () => {
  it('tem os 79 pluviômetros da capital, com ids únicos e coordenadas dentro do município', () => {
    expect(CEMADEN_SP_STATIONS).toHaveLength(79)
    expect(new Set(CEMADEN_SP_STATIONS.map((station) => station.id)).size).toBe(79)
    for (const station of CEMADEN_SP_STATIONS) {
      expect(station.latitude).toBeGreaterThan(-24.01)
      expect(station.latitude).toBeLessThan(-23.35)
      expect(station.longitude).toBeGreaterThan(-46.83)
      expect(station.longitude).toBeLessThan(-46.36)
    }
    expect(findCemadenStationById('3085')?.name).toBe('Luz')
    expect(findCemadenStationById('0')).toBeNull()
  })
})
