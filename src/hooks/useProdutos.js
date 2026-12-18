import { useQuery } from './useOperacoes'

export function useProdutos() {
  const { data, loading, error, reload } = useQuery('produtos', '*', { order: [['nome', true]] })
  return { produtos: data, loading, error, reload }
}
