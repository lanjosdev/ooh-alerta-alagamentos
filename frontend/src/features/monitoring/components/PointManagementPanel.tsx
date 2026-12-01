import { Archive, Loader2, MapPinPlus, Save } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { formatCoordinates, parseCoordinatesInput } from '@/features/monitoring/utils/coordinates'
import { usePlayerScene } from '@/features/player/hooks/usePlayerScene'
import {
  useArchivePoint,
  useSavePoint,
  useUpdatePoint,
} from '@/features/player/hooks/usePointMutations'
import { toApiError } from '@/lib/api-error'
import type { PlayerAssetSummary, PlayerSceneData, PlayerTarget } from '@/types/player'

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
const LABEL_CLASS = 'text-[11px] font-semibold text-muted-foreground'

type Candidates = NonNullable<PlayerSceneData['preparation']>['targetCorridor']

function errorMessage(error: unknown): string {
  return toApiError(error).message
}

function CorridorSelect({
  id,
  candidates,
  value,
  onChange,
}: {
  id: string
  candidates: NonNullable<Candidates>['candidates']
  value: string
  onChange: (value: string) => void
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={INPUT_CLASS}
    >
      {candidates.map((candidate) => (
        <option key={candidate.corridorKey} value={candidate.corridorKey}>
          {candidate.corridorName} ({Math.round(candidate.distanceMeters)} m)
        </option>
      ))}
    </select>
  )
}

/** Salvar o local do Preview como ponto (rascunho, origem tela). */
function SavePointForm({
  target,
  scene,
  onSaved,
}: {
  target: Extract<PlayerTarget, { kind: 'coordinates' }>
  scene: PlayerSceneData | null
  onSaved: (pointId: string) => void
}) {
  const preparation = scene?.preparation
  const corridor = preparation?.targetCorridor ?? null
  const [name, setName] = useState(
    corridor?.corridorName ?? target.label ?? scene?.editorial.corridorName ?? '',
  )
  const [corridorKey, setCorridorKey] = useState(corridor?.corridorKeys[0] ?? '')
  const [campaign, setCampaign] = useState('')
  const savePoint = useSavePoint()

  if (!preparation || preparation.status === 'indisponivel') {
    return (
      <p className="text-xs text-muted-foreground">
        As vias deste local não carregaram: o ponto só pode ser salvo depois que o Preview mostrar
        os trechos.
      </p>
    )
  }
  if (preparation.status === 'em_andamento') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Preparando os trechos deste local. O salvar fica disponível quando terminar.
      </p>
    )
  }

  const candidates = corridor?.candidates ?? []
  const nameIsValid = name.trim().length >= 3

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!nameIsValid) {
      return
    }
    savePoint.mutate(
      {
        lat: target.lat,
        lon: target.lon,
        name: name.trim(),
        campaign: campaign.trim() || null,
        targetCorridorKey: corridorKey || undefined,
      },
      {
        onSuccess: (point) => {
          toast.success(`Ponto "${point.name}" salvo como rascunho.`)
          onSaved(point.id)
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5" aria-label="Salvar ponto">
      <div className="space-y-1">
        <label htmlFor="save-point-name" className={LABEL_CLASS}>
          Nome do ponto
        </label>
        <input
          id="save-point-name"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          className={INPUT_CLASS}
        />
      </div>
      {candidates.length > 0 ? (
        <div className="space-y-1">
          <label htmlFor="save-point-corridor" className={LABEL_CLASS}>
            Via alvo
          </label>
          <CorridorSelect
            id="save-point-corridor"
            candidates={candidates}
            value={corridorKey}
            onChange={setCorridorKey}
          />
        </div>
      ) : null}
      <div className="space-y-1">
        <label htmlFor="save-point-campaign" className={LABEL_CLASS}>
          Campanha (opcional)
        </label>
        <input
          id="save-point-campaign"
          value={campaign}
          maxLength={80}
          onChange={(event) => setCampaign(event.target.value)}
          className={INPUT_CLASS}
        />
      </div>
      <Button type="submit" size="sm" disabled={!nameIsValid || savePoint.isPending}>
        {savePoint.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <MapPinPlus className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {savePoint.isPending ? 'Salvando…' : 'Salvar como rascunho'}
      </Button>
    </form>
  )
}

/** Editar nome, campanha e local de um ponto salvo pela tela, ou arquivá-lo. */
function EditPointForm({
  asset,
  onArchived,
}: {
  asset: PlayerAssetSummary
  onArchived: () => void
}) {
  const originalCoordinates = formatCoordinates(asset.latitude, asset.longitude)
  const [name, setName] = useState(asset.name)
  const [campaign, setCampaign] = useState(asset.campaign ?? '')
  const [coordinatesText, setCoordinatesText] = useState(originalCoordinates)
  const [newLocation, setNewLocation] = useState<{ lat: number; lon: number } | null>(null)
  const [corridorKey, setCorridorKey] = useState('')
  const [confirmArchive, setConfirmArchive] = useState(false)
  const updatePoint = useUpdatePoint()
  const archivePoint = useArchivePoint()

  // Vias do novo local: a mesma cena do clique livre (serviço único de preparação).
  const newLocationScene = usePlayerScene(
    newLocation ? { kind: 'coordinates', lat: newLocation.lat, lon: newLocation.lon } : null,
    {},
  )
  const newPreparation = newLocationScene.isPlaceholderData
    ? undefined
    : newLocationScene.data?.preparation
  const newCandidates = newPreparation?.targetCorridor?.candidates ?? []

  const parsedCoordinates = parseCoordinatesInput(coordinatesText)
  const coordinatesChanged = coordinatesText.trim() !== originalCoordinates
  const coordinatesError =
    coordinatesChanged && parsedCoordinates.kind !== 'coordinates'
      ? parsedCoordinates.kind === 'invalid'
        ? parsedCoordinates.message
        : 'Use o formato "lat, lon" (ex.: -23.5422, -46.5820).'
      : null
  const locationReady =
    !coordinatesChanged ||
    (newLocation !== null && newPreparation?.status === 'pronta' && corridorKey !== '')
  const nameIsValid = name.trim().length >= 3

  const handleLoadLocation = () => {
    if (parsedCoordinates.kind !== 'coordinates') {
      return
    }
    setCorridorKey('')
    setNewLocation({ lat: parsedCoordinates.lat, lon: parsedCoordinates.lon })
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!nameIsValid || coordinatesError || !locationReady) {
      return
    }
    updatePoint.mutate(
      {
        id: asset.id,
        input: {
          name: name.trim(),
          campaign: campaign.trim() || null,
          ...(coordinatesChanged && newLocation
            ? { lat: newLocation.lat, lon: newLocation.lon, targetCorridorKey: corridorKey }
            : {}),
        },
      },
      {
        onSuccess: (point) => toast.success(`Ponto "${point.name}" atualizado.`),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )
  }

  const handleArchive = () => {
    archivePoint.mutate(asset.id, {
      onSuccess: (point) => {
        toast.success(`Ponto "${point.name}" arquivado.`)
        onArchived()
      },
      onError: (error) => toast.error(errorMessage(error)),
    })
  }

  return (
    <div className="space-y-3">
      <form onSubmit={handleSubmit} className="space-y-2.5" aria-label="Editar ponto">
        <div className="space-y-1">
          <label htmlFor="edit-point-name" className={LABEL_CLASS}>
            Nome do ponto
          </label>
          <input
            id="edit-point-name"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-point-campaign" className={LABEL_CLASS}>
            Campanha (opcional)
          </label>
          <input
            id="edit-point-campaign"
            value={campaign}
            maxLength={80}
            onChange={(event) => setCampaign(event.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-point-coordinates" className={LABEL_CLASS}>
            Coordenadas (lat, lon)
          </label>
          <div className="flex gap-1.5">
            <input
              id="edit-point-coordinates"
              value={coordinatesText}
              onChange={(event) => {
                setCoordinatesText(event.target.value)
                setNewLocation(null)
                setCorridorKey('')
              }}
              className={INPUT_CLASS}
            />
            {coordinatesChanged ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={parsedCoordinates.kind !== 'coordinates'}
                onClick={handleLoadLocation}
              >
                Carregar vias
              </Button>
            ) : null}
          </div>
          {coordinatesError ? (
            <p className="text-[11px] text-status-error-fg">{coordinatesError}</p>
          ) : null}
          {coordinatesChanged && newLocation ? (
            newPreparation?.status === 'pronta' && newCandidates.length > 0 ? (
              <div className="space-y-1 pt-1">
                <label htmlFor="edit-point-corridor" className={LABEL_CLASS}>
                  Via alvo no novo local
                </label>
                <CorridorSelect
                  id="edit-point-corridor"
                  candidates={newCandidates}
                  value={corridorKey}
                  onChange={setCorridorKey}
                />
                {corridorKey === '' ? (
                  <p className="text-[11px] text-muted-foreground">
                    Escolha a via alvo para salvar o novo local.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                {newPreparation?.status === 'indisponivel' || newLocationScene.isError ? (
                  'As vias do novo local não carregaram. Tente de novo em instantes.'
                ) : newPreparation?.status === 'pronta' ? (
                  'Nenhuma via com nome perto do novo local.'
                ) : (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Preparando as vias do novo local (pode levar dezenas de segundos)…
                  </>
                )}
              </p>
            )
          ) : null}
        </div>
        <Button
          type="submit"
          size="sm"
          disabled={
            !nameIsValid || Boolean(coordinatesError) || !locationReady || updatePoint.isPending
          }
        >
          {updatePoint.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {updatePoint.isPending ? 'Salvando…' : 'Salvar alterações'}
        </Button>
      </form>

      <div className="border-t border-border pt-3">
        {confirmArchive ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-foreground">
              Arquivar este ponto? Ele sai da lista, e o histórico fica guardado.
            </span>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={archivePoint.isPending}
              onClick={handleArchive}
            >
              Confirmar arquivamento
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setConfirmArchive(false)}
            >
              Cancelar
            </Button>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirmArchive(true)}>
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            Arquivar ponto
          </Button>
        )}
      </div>
    </div>
  )
}

export interface PointManagementPanelProps {
  target: PlayerTarget | null
  scene: PlayerSceneData | null
  /**
   * `false` enquanto a cena exibida ainda é a do alvo anterior (dados de transição do TanStack
   * Query): o formulário não pode oferecer as vias de outro local.
   */
  sceneMatchesTarget: boolean
  /** Resumo do ponto selecionado (quando o alvo é um ponto da lista). */
  asset: PlayerAssetSummary | null
  onSaved: (pointId: string) => void
  onArchived: () => void
}

/**
 * Pontos salvos pela tela (B-38): salvar o local do Preview como rascunho, editar nome, campanha e
 * local dos pontos da tela e arquivá-los. Os pontos curados ficam protegidos.
 */
export function PointManagementPanel({
  target,
  scene,
  sceneMatchesTarget,
  asset,
  onSaved,
  onArchived,
}: PointManagementPanelProps) {
  if (!target) {
    return null
  }

  if (target.kind === 'coordinates') {
    return (
      <Card>
        <CardContent className="space-y-2.5 p-4">
          <h3 className="text-sm font-semibold text-foreground">Salvar este local como ponto</h3>
          {!sceneMatchesTarget || scene?.targetKind !== 'coordinates' ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Carregando o local selecionado…
            </p>
          ) : (
            <SavePointForm
              key={`${target.lat.toFixed(5)}:${target.lon.toFixed(5)}:${scene?.preparation?.status ?? 'sem-cena'}`}
              target={target}
              scene={scene}
              onSaved={onSaved}
            />
          )}
        </CardContent>
      </Card>
    )
  }

  if (!asset) {
    return null
  }

  return (
    <Card>
      <CardContent className="space-y-2.5 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-sm font-semibold text-foreground">Cadastro do ponto</h3>
          {asset.status === 'rascunho' ? <Badge variant="outline">Rascunho</Badge> : null}
          {asset.origin === 'curado' ? <Badge variant="secondary">Curado</Badge> : null}
          {asset.campaign ? <Badge variant="outline">{asset.campaign}</Badge> : null}
        </div>
        {asset.editable ? (
          <EditPointForm
            key={`${asset.id}:${asset.name}:${asset.campaign ?? ''}:${asset.latitude}:${asset.longitude}`}
            asset={asset}
            onArchived={onArchived}
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            Ponto curado: protegido. Só os pontos salvos pela tela podem ser editados ou arquivados
            aqui.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
