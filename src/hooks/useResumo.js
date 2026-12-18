import { useCallback, useEffect, useState } from 'react'
import { resumoFinanceiro } from '../lib/stock'
import { friendlyError } from '../lib/format'

/** Indicadores calculados no banco para o período (sem limite de linhas). */
export function useResumo(inicio, fim) {
  const [resumo, setResumo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!inicio || !fim || inicio > fim) return
    setLoading(true)
    const { data, error: err } = await resumoFinanceiro(inicio, fim)
    if (err) setError(friendlyError(err))
    else { setError(''); setResumo(data) }
    setLoading(false)
  }, [inicio, fim])

  useEffect(() => { reload() }, [reload])
  return { resumo, loading, error, reload }
}
