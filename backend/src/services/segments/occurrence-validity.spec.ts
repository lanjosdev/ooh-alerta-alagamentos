import { describe, expect, it } from 'vitest'
import type { LiveOccurrenceLocation, LocatedFloodingPoint } from '../alerts/alert-types.js'
import { applyOccurrenceValidity, occurrenceAgeMinutes } from './occurrence-validity.js'

function located(
  timeWindow: string | null,
  options: { passable?: boolean; active?: boolean; location?: Partial<LiveOccurrenceLocation> } = {},
): LocatedFloodingPoint {
  const passable = options.passable ?? false
  const active = options.active ?? true
  return {
    zone: 'Zona Leste',
    neighborhood: 'Mooca',
    street: 'AV ALCANTARA MACHADO',
    direction: 'AMBOS',
    reference: null,
    timeWindow,
    status: `${active ? 'ativo' : 'inativo'}-${passable ? 'transitavel' : 'intransitavel'}`,
    active,
    passable,
    location: {
      quality: 'trecho',
      distanceMeters: 120,
      segmentIds: ['1:0'],
      ceiling: passable ? 2 : 3,
      effect: 'eleva',
      validity: 'vigente',
      withinRadius: true,
      visible: true,
      position: null,
      bearingDegrees: null,
      ...options.location,
    },
  }
}

const AT_20H = 20 * 60

describe('occurrenceAgeMinutes', () => {
  it('conta desde o início registrado pelo CGE', () => {
    expect(occurrenceAgeMinutes('Desde 15:38', AT_20H)).toBe(262)
    expect(occurrenceAgeMinutes('De 14:00 a 15:00', AT_20H)).toBe(360)
  })

  it('sem horário ou com início depois da cena: null', () => {
    expect(occurrenceAgeMinutes(null, AT_20H)).toBeNull()
    expect(occurrenceAgeMinutes('Desde 21:00', AT_20H)).toBeNull()
  })
})

describe('applyOccurrenceValidity (B-44, DEC-22)', () => {
  it('até 6 h segue vigente, mesmo com a estação sem chuva se tiver até 2 h', () => {
    const [recent] = applyOccurrenceValidity([located('Desde 18:30')], {
      referenceMinutes: AT_20H,
      dryMinutes: 90,
    })
    expect(recent?.location).toMatchObject({ effect: 'eleva', ceiling: 3, validity: 'vigente' })
  })

  it('mais de 6 h: teto ATENÇÃO, e a ocorrência continua na cena', () => {
    const [old] = applyOccurrenceValidity([located('Desde 13:59')], {
      referenceMinutes: AT_20H,
      dryMinutes: null,
    })
    expect(old?.location).toMatchObject({ effect: 'atencao', ceiling: 1, validity: 'prazo_esgotado' })
    expect(old?.active).toBe(true)
  })

  it('6 h exatas ainda valem', () => {
    const [limit] = applyOccurrenceValidity([located('Desde 14:00')], {
      referenceMinutes: AT_20H,
      dryMinutes: null,
    })
    expect(limit?.location.validity).toBe('vigente')
  })

  it('mais de 2 h e estação sem chuva há 60 min: cai um nível', () => {
    const [impassable, passable] = applyOccurrenceValidity(
      [located('Desde 17:00'), located('Desde 17:00', { passable: true })],
      { referenceMinutes: AT_20H, dryMinutes: 60 },
    )
    // CRÍTICO → ALERTA (segue elevando)
    expect(impassable?.location).toMatchObject({ effect: 'eleva', ceiling: 2, validity: 'rebaixado' })
    // ALERTA → ATENÇÃO (só garante ATENÇÃO, nunca some)
    expect(passable?.location).toMatchObject({ effect: 'atencao', ceiling: 1, validity: 'rebaixado' })
  })

  it('o rebaixamento parte do nível já limitado pelo teto', () => {
    const [capped] = applyOccurrenceValidity([located('Desde 17:00', { location: { ceiling: 2 } })], {
      referenceMinutes: AT_20H,
      dryMinutes: 120,
    })
    expect(capped?.location).toMatchObject({ effect: 'atencao', ceiling: 1 })
  })

  it('sem dado da estação ou com chuva recente: não rebaixa', () => {
    const points = [located('Desde 17:00')]
    for (const dryMinutes of [null, 59]) {
      const [point] = applyOccurrenceValidity(points, { referenceMinutes: AT_20H, dryMinutes })
      expect(point?.location).toMatchObject({ effect: 'eleva', ceiling: 3, validity: 'vigente' })
    }
  })

  it('não mexe no que só garante ATENÇÃO, na aba técnica, nas inativas nem sem horário', () => {
    const untouched = [
      located('Desde 10:00', { location: { effect: 'atencao', ceiling: 1 } }),
      located('Desde 10:00', { location: { effect: 'tecnica', ceiling: 0 } }),
      located('De 10:00 a 11:00', { active: false }),
      located(null),
    ]
    const result = applyOccurrenceValidity(untouched, { referenceMinutes: AT_20H, dryMinutes: 600 })
    expect(result).toEqual(untouched)
  })
})
