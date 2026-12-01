import { useMutation, useQueryClient } from '@tanstack/react-query'
import { playerKeys } from '@/features/player/hooks/playerKeys'
import { playerService } from '@/services/playerService'
import type { SavePointInput, UpdatePointInput } from '@/types/player'

/** Salvar, editar e arquivar pontos pela tela (B-38): atualizam a lista e as cenas do Player. */
export function useSavePoint() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SavePointInput) => playerService.savePoint(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: playerKeys.all }),
  })
}

export function useUpdatePoint() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdatePointInput }) =>
      playerService.updatePoint(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: playerKeys.all }),
  })
}

export function useArchivePoint() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => playerService.archivePoint(id),
    onSuccess: (_point, id) => {
      // O ponto arquivado sai da cena (404): descarta as cenas dele em vez de buscá-las de novo.
      queryClient.removeQueries({
        predicate: (query) => {
          const target = query.queryKey[2]
          return (
            query.queryKey[1] === 'scene' &&
            typeof target === 'object' &&
            target !== null &&
            'assetId' in target &&
            target.assetId === id
          )
        },
      })
      // Sem await: a seleção sai do ponto arquivado (onSuccess do mutate) antes de qualquer refetch.
      void queryClient.invalidateQueries({ queryKey: [...playerKeys.all, 'assets'] })
    },
  })
}
