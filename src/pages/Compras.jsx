import { useMemo, useState } from 'react'
import { ShoppingCart, PackageCheck, DollarSign, AlertTriangle, Plus, Ban, Search } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import { Badge, Empty, ErrorAlert, Loading } from '../components/States'
import { useProdutos } from '../hooks/useProdutos'
import { useCompras } from '../hooks/useOperacoes'
import { useFeedback } from '../hooks/useFeedback'
import { registrarCompra, atualizarStatusCompra } from '../lib/stock'
import { brl, centavos, dataBR, friendlyError, parseValor } from '../lib/format'
import { todayInput } from '../lib/date'

const STATUS_NOVA = ['Em análise', 'Em rota', 'Recebido']
const novoForm = () => ({ produtoId: '', fornecedor: '', quantidade: '1', custo: '', prazo: '', data: todayInput(), status: 'Em análise' })
const toneStatus = (s) => ({ Recebido: 'ok', Cancelada: 'muted', 'Em rota': 'info' }[s] || 'warn')

export default function Compras() {
  const { produtos, loading: pl, reload: reloadProdutos } = useProdutos()
  const { data: compras, loading, error, reload } = useCompras()
  const { toast, confirm } = useFeedback()
  const [form, setForm] = useState(novoForm)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [busca, setBusca] = useState('')
  const [limite, setLimite] = useState(30)

  const ativas = useMemo(() => compras.filter((c) => c.status !== 'Cancelada'), [compras])
  const resumo = useMemo(() => ({
    itens: ativas.reduce((s, c) => s + (c.compra_itens?.[0]?.quantidade || 0), 0),
    total: centavos(ativas.reduce((s, c) => s + Number(c.total), 0)),
    pendentes: ativas.filter((c) => c.status !== 'Recebido').length,
    criticos: produtos.filter((p) => p.ativo !== false && p.estoque_atual <= p.estoque_minimo).length,
  }), [ativas, produtos])

  const qtd = Number.parseInt(form.quantidade, 10)
  const custo = parseValor(form.custo)

  function set(campo, valor) {
    setForm((f) => {
      const novo = { ...f, [campo]: valor }
      if (campo === 'produtoId') {
        const p = produtos.find((x) => x.id === valor)
        novo.custo = p && Number(p.preco_custo) > 0 ? String(p.preco_custo) : ''
      }
      return novo
    })
  }

  async function submit(e) {
    e.preventDefault()
    setFormError('')
    if (!form.produtoId) return setFormError('Selecione o produto.')
    if (!Number.isInteger(qtd) || qtd < 1) return setFormError('Quantidade inválida.')
    if (!Number.isFinite(custo) || custo < 0) return setFormError('Custo inválido.')
    if (!form.data) return setFormError('Informe a data.')
    setSaving(true)
    const r = await registrarCompra({
      p_fornecedor: form.fornecedor, p_produto_id: form.produtoId, p_quantidade: qtd, p_custo_unitario: custo,
      p_data: form.data, p_prazo: form.prazo, p_status: form.status,
    })
    setSaving(false)
    if (r.error) return setFormError(friendlyError(r.error))
    toast(form.status === 'Recebido' ? 'Compra registrada e estoque atualizado.' : 'Compra registrada.')
    setForm(novoForm())
    reload(); reloadProdutos()
  }

  async function mudarStatus(c, status) {
    if (status === c.status) return
    const i = c.compra_itens?.[0]
    if (status === 'Recebido' || status === 'Cancelada') {
      const ok = await confirm({
        titulo: status === 'Recebido' ? 'Confirmar recebimento' : 'Cancelar compra',
        mensagem: status === 'Recebido'
          ? `Marcar como recebida? ${i?.quantidade} unidade(s) de ${i?.produtos?.nome} entram no estoque e o custo médio é recalculado.`
          : c.status === 'Recebido'
            ? `Cancelar esta compra já recebida? ${i?.quantidade} unidade(s) saem do estoque. Só é possível se o produto não teve movimentações depois do recebimento.`
            : 'Cancelar esta compra? Ela continua no histórico como "Cancelada".',
        confirmar: status === 'Recebido' ? 'Marcar como recebida' : 'Cancelar compra',
        perigo: status === 'Cancelada',
      })
      if (!ok) return
    }
    const r = await atualizarStatusCompra(c.id, status)
    if (r.error) return toast(friendlyError(r.error), 'error')
    toast(`Compra marcada como "${status}".`)
    reload(); reloadProdutos()
  }

  const list = useMemo(() => {
    const q = busca.toLowerCase().trim()
    return q ? compras.filter((c) => c.fornecedor.toLowerCase().includes(q) || c.compra_itens?.some((i) => i.produtos?.nome?.toLowerCase().includes(q))) : compras
  }, [compras, busca])

  return (
    <div>
      <PageHeader title="Compras" subtitle="Somente compras recebidas aumentam o estoque." />
      <ErrorAlert>{error}</ErrorAlert>
      <div className="stats-grid">
        <StatCard title="Compras" value={ativas.length} icon={ShoppingCart} tone="indigo" hint={`${resumo.pendentes} aguardando recebimento`} />
        <StatCard title="Itens comprados" value={resumo.itens} icon={PackageCheck} tone="green" />
        <StatCard title="Total investido" value={brl(resumo.total)} icon={DollarSign} tone="amber" hint="Compras não canceladas" />
        <StatCard title="Produtos críticos" value={resumo.criticos} icon={AlertTriangle} tone="red" hint="No mínimo ou abaixo" />
      </div>

      <div className="card form-card">
        <h3>Registrar compra</h3>
        <form onSubmit={submit} noValidate>
          <div className="inline-form">
            <div className="form-group">
              <label htmlFor="c-prod">Produto *</label>
              <select id="c-prod" value={form.produtoId} onChange={(e) => set('produtoId', e.target.value)}>
                <option value="">Selecione</option>
                {produtos.filter((p) => p.ativo !== false).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </div>
            <div className="form-group"><label htmlFor="c-forn">Fornecedor</label><input id="c-forn" value={form.fornecedor} onChange={(e) => set('fornecedor', e.target.value)} /></div>
            <div className="form-group"><label htmlFor="c-qtd">Quantidade *</label><input id="c-qtd" type="number" min="1" value={form.quantidade} onChange={(e) => set('quantidade', e.target.value)} /></div>
            <div className="form-group"><label htmlFor="c-custo">Custo unitário *</label><input id="c-custo" inputMode="decimal" value={form.custo} onChange={(e) => set('custo', e.target.value)} /></div>
            <div className="form-group"><label htmlFor="c-data">Data *</label><input id="c-data" type="date" value={form.data} onChange={(e) => set('data', e.target.value)} /></div>
            <div className="form-group"><label htmlFor="c-prazo">Prazo</label><input id="c-prazo" value={form.prazo} onChange={(e) => set('prazo', e.target.value)} placeholder="Ex.: 10 dias" /></div>
            <div className="form-group">
              <label htmlFor="c-status">Status</label>
              <select id="c-status" value={form.status} onChange={(e) => set('status', e.target.value)}>{STATUS_NOVA.map((s) => <option key={s}>{s}</option>)}</select>
            </div>
          </div>
          <div className="form-summary">
            <span>Total: <strong>{brl(Number.isInteger(qtd) && Number.isFinite(custo) ? centavos(qtd * custo) : 0)}</strong></span>
            <button className="btn primary" disabled={saving || pl}><Plus size={16} />{saving ? 'Salvando...' : 'Salvar compra'}</button>
          </div>
          <ErrorAlert>{formError}</ErrorAlert>
        </form>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search"><Search size={17} /><input value={busca} onChange={(e) => { setBusca(e.target.value); setLimite(30) }} placeholder="Buscar fornecedor ou produto" aria-label="Buscar compra" /></div>
          <span className="muted">{list.length} registros</span>
        </div>
        {loading ? <Loading /> : !list.length ? <Empty icon={ShoppingCart} texto="Nenhuma compra encontrada." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Produto</th><th>Fornecedor</th><th className="num">Qtd.</th><th className="num">Custo un.</th><th className="num">Total</th><th>Data</th><th>Status</th><th /></tr></thead>
              <tbody>
                {list.slice(0, limite).map((c) => {
                  const i = c.compra_itens?.[0]
                  const opcoes = c.status === 'Recebido' ? ['Recebido', 'Cancelada'] : ['Em análise', 'Em rota', 'Recebido', 'Cancelada']
                  return (
                    <tr key={c.id} className={c.status === 'Cancelada' ? 'riscado' : ''}>
                      <td data-label="Produto"><strong>{i?.produtos?.nome || '—'}</strong>{c.prazo && <small>Prazo: {c.prazo}</small>}</td>
                      <td data-label="Fornecedor">{c.fornecedor}</td>
                      <td data-label="Qtd." className="num">{i?.quantidade}</td>
                      <td data-label="Custo un." className="num">{brl(i?.custo_unitario)}</td>
                      <td data-label="Total" className="num">{brl(c.total)}</td>
                      <td data-label="Data">{dataBR(c.data)}</td>
                      <td data-label="Status">
                        {c.status === 'Cancelada' ? <Badge tone="muted">Cancelada</Badge> : (
                          <select className={`status-select ${toneStatus(c.status)}`} value={c.status} onChange={(e) => mudarStatus(c, e.target.value)} aria-label="Status da compra">
                            {opcoes.map((s) => <option key={s}>{s}</option>)}
                          </select>
                        )}
                      </td>
                      <td className="actions">
                        {c.status !== 'Cancelada' && <button type="button" className="icon-btn danger" title="Cancelar compra" aria-label="Cancelar compra" onClick={() => mudarStatus(c, 'Cancelada')}><Ban size={16} /></button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {list.length > limite && (
              <div className="pagination">
                <span className="muted">Mostrando {limite} de {list.length}</span>
                <button type="button" className="btn ghost sm" onClick={() => setLimite((n) => n + 30)}>Mostrar mais</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
