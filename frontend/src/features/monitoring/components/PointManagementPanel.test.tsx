import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { playerService } from '@/services/playerService'
import { mockPlayerAssetsData, mockPlayerSceneCoordinates } from '@/test/fixtures/player'
import type { PlayerAssetSummary, PlayerPointData, PlayerSceneData } from '@/types/player'
import { PointManagementPanel } from './PointManagementPanel'

vi.mock('@/services/playerService', async () => {
  const actual = await vi.importActual<typeof import('@/services/playerService')>(
    '@/services/playerService',
  )
  return {
    playerService: {
      ...actual.playerService,
      getScene: vi.fn(),
      savePoint: vi.fn(),
      updatePoint: vi.fn(),
      archivePoint: vi.fn(),
    },
  }
})

const preparedScene: PlayerSceneData = {
  ...mockPlayerSceneCoordinates,
  preparation: {
    status: 'pronta',
    frameRings: null,
    evaluatedAreaRings: null,
    targetCorridor: {
      corridorName: 'Avenida Alcântara Machado',
      corridorKeys: ['AVENIDA RADIAL LESTE'],
      distanceMeters: 4.2,
      confidence: 'ok',
      selection: 'automatico',
      candidates: [
        {
          corridorName: 'Avenida Alcântara Machado',
          corridorKey: 'AVENIDA RADIAL LESTE',
          distanceMeters: 4.2,
        },
        { corridorName: 'Rua Melo Freire', corridorKey: 'RUA MELO FREIRE', distanceMeters: 48 },
      ],
    },
    evaluatedSegmentsCount: 2140,
    preparedAt: '2026-12-01T12:00:00.000Z',
  },
}

const savedPoint: PlayerPointData = {
  id: 'radial-teste-abc123',
  name: 'Radial — teste',
  status: 'rascunho',
  origin: 'tela',
  campaign: 'Verão',
  currentRevision: 1,
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
  archivedAt: null,
  latitude: -23.5422,
  longitude: -46.582,
  corridorName: 'Rua Melo Freire',
  targetCorridor: null,
}

const screenAsset: PlayerAssetSummary = {
  ...mockPlayerAssetsData.assets[0],
  id: savedPoint.id,
  name: savedPoint.name,
  latitude: -23.5422,
  longitude: -46.582,
  status: 'rascunho',
  origin: 'tela',
  campaign: 'Verão',
  editable: true,
}

function renderPanel(props: React.ComponentProps<typeof PointManagementPanel>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <PointManagementPanel {...props} />
    </QueryClientProvider>,
  )
}

describe('PointManagementPanel (B-38)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('salva o local do Preview como rascunho com nome, via alvo e campanha', async () => {
    const user = userEvent.setup()
    vi.mocked(playerService.savePoint).mockResolvedValueOnce(savedPoint)
    const onSaved = vi.fn()

    renderPanel({
      target: { kind: 'coordinates', lat: -23.5422, lon: -46.582 },
      scene: preparedScene,
      sceneMatchesTarget: true,
      asset: null,
      onSaved,
      onArchived: vi.fn(),
    })

    const name = screen.getByLabelText('Nome do ponto')
    expect(name).toHaveValue('Avenida Alcântara Machado')
    await user.clear(name)
    await user.type(name, 'Radial — teste')
    await user.selectOptions(screen.getByLabelText('Via alvo'), 'RUA MELO FREIRE')
    await user.type(screen.getByLabelText('Campanha (opcional)'), 'Verão')
    await user.click(screen.getByRole('button', { name: /Salvar como rascunho/i }))

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('radial-teste-abc123'))
    expect(playerService.savePoint).toHaveBeenCalledWith({
      lat: -23.5422,
      lon: -46.582,
      name: 'Radial — teste',
      campaign: 'Verão',
      targetCorridorKey: 'RUA MELO FREIRE',
    })
  })

  it('não oferece as vias da cena anterior enquanto o novo local carrega', () => {
    renderPanel({
      target: { kind: 'coordinates', lat: -23.5422, lon: -46.582 },
      scene: preparedScene,
      sceneMatchesTarget: false,
      asset: null,
      onSaved: vi.fn(),
      onArchived: vi.fn(),
    })

    expect(screen.getByText(/Carregando o local selecionado/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Via alvo')).not.toBeInTheDocument()
  })

  it('espera a preparação do local antes de permitir salvar', () => {
    renderPanel({
      target: { kind: 'coordinates', lat: -23.5422, lon: -46.582 },
      scene: {
        ...preparedScene,
        preparation: { ...preparedScene.preparation!, status: 'em_andamento' },
      },
      sceneMatchesTarget: true,
      asset: null,
      onSaved: vi.fn(),
      onArchived: vi.fn(),
    })

    expect(screen.getByText(/Preparando os trechos deste local/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Salvar como rascunho/i })).not.toBeInTheDocument()
  })

  it('protege os pontos curados', () => {
    renderPanel({
      target: { kind: 'asset', assetId: mockPlayerAssetsData.assets[0].id },
      scene: null,
      sceneMatchesTarget: true,
      asset: { ...mockPlayerAssetsData.assets[0], origin: 'curado', editable: false },
      onSaved: vi.fn(),
      onArchived: vi.fn(),
    })

    expect(screen.getByText(/Ponto curado: protegido/i)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Editar ponto' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arquivar ponto/i })).not.toBeInTheDocument()
  })

  it('edita nome e campanha sem mudar o local e arquiva com confirmação', async () => {
    const user = userEvent.setup()
    vi.mocked(playerService.updatePoint).mockResolvedValueOnce({
      ...savedPoint,
      name: 'Renomeado',
      campaign: null,
    })
    vi.mocked(playerService.archivePoint).mockResolvedValueOnce({
      ...savedPoint,
      status: 'arquivado',
    })
    const onArchived = vi.fn()

    renderPanel({
      target: { kind: 'asset', assetId: screenAsset.id },
      scene: null,
      sceneMatchesTarget: true,
      asset: screenAsset,
      onSaved: vi.fn(),
      onArchived,
    })

    expect(screen.getByText('Rascunho')).toBeInTheDocument()
    expect(screen.getByLabelText('Coordenadas (lat, lon)')).toHaveValue('-23.542200, -46.582000')

    const name = screen.getByLabelText('Nome do ponto')
    await user.clear(name)
    await user.type(name, 'Renomeado')
    await user.clear(screen.getByLabelText('Campanha (opcional)'))
    await user.click(screen.getByRole('button', { name: /Salvar alterações/i }))

    await waitFor(() =>
      expect(playerService.updatePoint).toHaveBeenCalledWith(screenAsset.id, {
        name: 'Renomeado',
        campaign: null,
      }),
    )

    await user.click(screen.getByRole('button', { name: /Arquivar ponto/i }))
    await user.click(screen.getByRole('button', { name: /Confirmar arquivamento/i }))

    await waitFor(() => expect(onArchived).toHaveBeenCalled())
    expect(playerService.archivePoint).toHaveBeenCalledWith(screenAsset.id)
  })

  it('ao mudar as coordenadas, carrega as vias do novo local e exige a via alvo', async () => {
    const user = userEvent.setup()
    vi.mocked(playerService.getScene).mockResolvedValue(preparedScene)
    vi.mocked(playerService.updatePoint).mockResolvedValueOnce(savedPoint)

    renderPanel({
      target: { kind: 'asset', assetId: screenAsset.id },
      scene: null,
      sceneMatchesTarget: true,
      asset: screenAsset,
      onSaved: vi.fn(),
      onArchived: vi.fn(),
    })

    const coordinates = screen.getByLabelText('Coordenadas (lat, lon)')
    await user.clear(coordinates)
    await user.type(coordinates, '-23.5430, -46.5830')
    const save = screen.getByRole('button', { name: /Salvar alterações/i })
    expect(save).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /Carregar vias/i }))
    const corridor = await screen.findByLabelText('Via alvo no novo local')
    await user.selectOptions(corridor, 'AVENIDA RADIAL LESTE')
    expect(save).toBeEnabled()
    await user.click(save)

    await waitFor(() =>
      expect(playerService.updatePoint).toHaveBeenCalledWith(screenAsset.id, {
        name: screenAsset.name,
        campaign: 'Verão',
        lat: -23.543,
        lon: -46.583,
        targetCorridorKey: 'AVENIDA RADIAL LESTE',
      }),
    )
  })
})
