import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockRegionButanta } from '@/test/fixtures/alerts'
import { mockPlayerSceneCritical } from '@/test/fixtures/player'
import type { OohAlertDecision } from '@/types/alerts'
import type { RoadFloodFeature } from '@/types/player'
import { SceneEvidencePanel } from './SceneEvidencePanel'

const decision: OohAlertDecision = {
  ...mockRegionButanta,
  evidenceOrigin: 'provavel',
  sceneDriver: {
    kind: 'provavel',
    streetName: 'Avenida Alvo',
    otherStreetsCount: 0,
    locationQuality: 'trecho',
    distanceMeters: 120,
    neighborhood: null,
    startedAt: null,
    passable: null,
    onTarget: true,
    withinRadius: true,
  },
  visibleOccurrence: {
    streetName: 'Rua Distante',
    otherStreetsCount: 0,
    distanceMeters: 1180,
    startedAt: '15:38',
    passable: false,
    onTarget: false,
    withinRadius: false,
  },
  flooding: {
    ...mockRegionButanta.flooding,
    locatedPoints: [
      {
        zone: 'Oeste',
        neighborhood: 'Butantã',
        street: 'Rua Distante',
        direction: null,
        reference: null,
        timeWindow: 'Desde 15:38',
        status: 'ativo-intransitavel',
        active: true,
        passable: false,
        location: {
          quality: 'trecho',
          distanceMeters: 1180,
          segmentIds: ['9:0'],
          ceiling: 1,
          effect: 'atencao',
          validity: 'vigente',
          withinRadius: false,
          visible: true,
          position: [-46.72, -23.56],
          bearingDegrees: 92,
        },
      },
    ],
    probableSegments: [
      {
        segmentId: '1:0',
        streetName: 'Avenida Alvo',
        distanceMeters: 120,
        withinRadius: true,
        onTarget: true,
        floodDays5y: 5,
        stationId: 'A',
      },
    ],
  },
}

function withState(
  base: RoadFloodFeature,
  segmentState: RoadFloodFeature['properties']['segmentState'],
): RoadFloodFeature {
  return { ...base, properties: { ...base.properties, segmentState } }
}

describe('SceneEvidencePanel (B-25)', () => {
  it('mostra o motivo, a ocorrência visível, as ocorrências com rumo, os prováveis e os estados', () => {
    const [first] = mockPlayerSceneCritical.roads.features
    if (!first) {
      throw new Error('fixture sem trechos')
    }
    render(
      <SceneEvidencePanel
        decision={decision}
        features={[
          withState(first, 'provavel'),
          withState(first, 'risco_alto'),
          withState(first, 'risco_alto'),
        ]}
      />,
    )

    const driver = screen.getByRole('region', { name: 'Motivo da cena' })
    expect(
      within(driver).getByText('Provável (trecho crônico com chuva forte agora)'),
    ).toBeInTheDocument()
    expect(within(driver).getAllByText('Sim')).toHaveLength(2)

    const visible = screen.getByRole('region', { name: 'Ocorrência visível' })
    expect(within(visible).getByText('1,2 km')).toBeInTheDocument()
    expect(within(visible).getByText('Intransitável')).toBeInTheDocument()

    const row = within(screen.getByRole('region', { name: 'Ocorrências localizadas' }))
      .getAllByRole('row')
      .at(1)
    if (!row) {
      throw new Error('linha da ocorrência esperada')
    }
    expect(within(row).getByText('92° L')).toBeInTheDocument()
    expect(within(row).getByText('Garante ATENÇÃO')).toBeInTheDocument()
    expect(within(row).getByText('No trecho')).toBeInTheDocument()

    const probable = screen.getByRole('region', { name: 'Trechos prováveis' })
    expect(within(probable).getByText('5 dias em 5 anos')).toBeInTheDocument()
    expect(within(probable).getByText('Via alvo')).toBeInTheDocument()

    const states = screen.getByRole('region', { name: 'Trechos por estado' })
    expect(within(states).getByText('Provável: 1')).toBeInTheDocument()
    expect(within(states).getByText('Risco alto: 2')).toBeInTheDocument()
  })

  it('não aparece com payload anterior à etapa 4 (sem motivo, ocorrências nem estados)', () => {
    const { container } = render(<SceneEvidencePanel decision={mockRegionButanta} features={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
