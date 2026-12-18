import { useMemo, useState } from 'react'
import Modal from '../Modal'
import { ErrorAlert, Badge } from '../States'
import { registrarRecebimento } from '../../lib/stock'
import { FORMAS_PAGAMENTO, toneSituacao } from '../../lib/parcelas'
import { brl, centavos, dataBR, friendlyError, parseValor } from '../../lib/format'
import { todayInput } from '../../lib/date'

/**
 * Registra um recebimento numa venda.
 * - "Próximas parcelas": distribui o valor da parcela mais antiga para a mais nova.
 * - Parcela específica: paga só aquela (serve para antecipar).
 * Não cria venda, não mexe em faturamento, lucro nem estoque.
 */
export default function ReceberModal({ venda, parcelas, parcelaInicial, onClose, onSaved }) {
  const abertas = useMemo(
    () => parcelas.filter((p) => p.venda_id === venda.id && !p.cancelada && Number(p.saldo) > 0)
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.numero - b.numero),
    [parcelas, venda.id],
  )
  const saldoTotal = centavos(abertas.reduce((s, p) => s + Number(p.saldo), 0))
  const [parcelaId, setParcelaId] = useState(parcelaInicial?.id || '')
  const alvo = abertas.find((p) => p.id === parcelaId)
  const [valor, setValor] = useState(String(parcelaInicial ? parcelaInicial.saldo : abertas[0]?.saldo ?? ''))
  const [forma, setForma] = useState('Pix')
  const [data, setData] = useState(todayInput())
  const [obs, setObs] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const limite = alvo ? Number(alvo.saldo) : saldoTotal
  const v = parseValor(valor)

  // Prévia de como o valor será distribuído
  const distribuicao = useMemo(() => {
    if (!Number.isFinite(v) || v <= 0) return []
    let restante = Math.round(v * 100)
    const lista = alvo ? [alvo] : abertas
    const out = []
    for (const p of lista) {
      if (restante <= 0) break
      const parte = Math.min(Math.round(Number(p.saldo) * 100), restante)
      out.push({ ...p, parte: parte / 100, quita: parte === Math.round(Number(p.saldo) * 100) })
      restante -= parte
    }
    return out
  }, [v, alvo, abertas])

  function escolherParcela(id) {
    setParcelaId(id)
    const p = abertas.find((x) => x.id === id)
    setValor(String(p ? p.saldo : abertas[0]?.saldo ?? ''))
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!Number.isFinite(v) || v <= 0) return setError('Informe um valor maior que zero.')
    if (centavos(v) !== v) return setError('Use no máximo 2 casas decimais.')
    if (v > limite + 0.0001) return setError(`O valor não pode passar do saldo em aberto (${brl(limite)}).`)
    if (!data) return setError('Informe a data do recebimento.')
    if (data > todayInput()) return setError('A data do recebimento não pode ser futura.')
    setSaving(true)
    const r = await registrarRecebimento({
      p_venda_id: venda.id, p_valor: v, p_data: data, p_forma_pagamento: forma,
      p_observacao: obs.trim() || null, p_parcela_id: parcelaId || null,
    })
    setSaving(false)
    if (r.error) return setError(friendlyError(r.error))
    onSaved(v === saldoTotal ? 'Dívida quitada.' : `Recebimento de ${brl(v)} registrado.`)
  }

  return (
    <Modal
      title="Registrar recebimento"
      onClose={onClose}
      onSubmit={submit}
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={saving || !abertas.length}>{saving ? 'Salvando...' : 'Confirmar recebimento'}</button>
        </>
      )}
    >
      <div className="info-box">
        <div><span>Cliente</span><strong>{venda.cliente_nome || venda.cliente}</strong></div>
        <div><span>Venda</span><strong>{dataBR(venda.data || venda.data_venda)} · {brl(venda.total ?? venda.total_venda)}</strong></div>
        <div><span>Saldo em aberto</span><strong className="text-danger">{brl(saldoTotal)}</strong></div>
      </div>

      {!abertas.length ? <p className="muted">Esta venda não tem parcelas em aberto.</p> : (
        <>
          <div className="form-group">
            <label htmlFor="rc-parcela">Aplicar em</label>
            <select id="rc-parcela" value={parcelaId} onChange={(e) => escolherParcela(e.target.value)}>
              <option value="">Próximas parcelas em aberto (da mais antiga para a mais nova)</option>
              {abertas.map((p) => (
                <option key={p.id} value={p.id}>
                  Só a parcela {p.numero}/{p.total_parcelas} · vence {dataBR(p.vencimento)} · saldo {brl(p.saldo)}
                </option>
              ))}
            </select>
          </div>

          <div className="quick-values">
            {alvo
              ? <button type="button" className="chip" onClick={() => setValor(String(alvo.saldo))}>Parcela inteira {brl(alvo.saldo)}</button>
              : <button type="button" className="chip" onClick={() => setValor(String(abertas[0].saldo))}>Próxima parcela {brl(abertas[0].saldo)}</button>}
            <button type="button" className="chip" onClick={() => { setParcelaId(''); setValor(String(saldoTotal)) }}>Quitar tudo {brl(saldoTotal)}</button>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="rc-valor">Valor recebido (R$) *</label>
              <input id="rc-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required />
            </div>
            <div className="form-group">
              <label htmlFor="rc-data">Data *</label>
              <input id="rc-data" type="date" value={data} max={todayInput()} onChange={(e) => setData(e.target.value)} required />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="rc-forma">Forma de pagamento *</label>
              <select id="rc-forma" value={forma} onChange={(e) => setForma(e.target.value)}>
                {FORMAS_PAGAMENTO.map((f) => <option key={f}>{f}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="rc-obs">Observação</label>
              <input id="rc-obs" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" />
            </div>
          </div>

          {distribuicao.length > 0 && (
            <div className="preview">
              <span className="preview-title">Como será aplicado</span>
              {distribuicao.map((p) => (
                <div key={p.id} className="preview-row">
                  <span>Parcela {p.numero}/{p.total_parcelas} <small>vence {dataBR(p.vencimento)}</small></span>
                  <span>{brl(p.parte)} <Badge tone={p.quita ? 'ok' : toneSituacao('Parcialmente paga')}>{p.quita ? 'quita' : 'parcial'}</Badge></span>
                </div>
              ))}
            </div>
          )}
          <p className="hint">O recebimento não altera faturamento, lucro nem estoque. Eles já foram contados na venda.</p>
        </>
      )}
      <ErrorAlert>{error}</ErrorAlert>
    </Modal>
  )
}
