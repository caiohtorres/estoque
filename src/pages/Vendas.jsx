import { useMemo, useState } from 'react'
import { Wallet, TrendingUp, Coins, ReceiptText, Plus, Ban, Search, HandCoins, CalendarPlus } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import { Badge, Empty, ErrorAlert, Loading } from '../components/States'
import ParcelasForm from '../components/receber/ParcelasForm'
import ReceberModal from '../components/receber/ReceberModal'
import SaldoAntigoModal from '../components/receber/SaldoAntigoModal'
import { useProdutos } from '../hooks/useProdutos'
import { useClientes, useParcelas, useVendas, useVendasFinanceiro } from '../hooks/useOperacoes'
import { useFeedback } from '../hooks/useFeedback'
import { cancelarVenda, registrarVendaCompleta } from '../lib/stock'
import { FORMAS_VENDA, validarParcelas } from '../lib/parcelas'
import { brl, centavos, dataBR, friendlyError, parseValor } from '../lib/format'
import { addMonths, todayInput } from '../lib/date'

const STATUS = ['Pago', 'Em entrega', 'Pendente']
const novoForm = () => ({
  cliente: '', produtoId: '', quantidade: '1', preco: '', data: todayInput(), status: 'Pago',
  forma: 'Pix', entrada: '', parc: { quantidade: '2', primeiroVencimento: addMonths(todayInput(), 1), datasPersonalizadas: null },
})

function situacaoFinanceira(f) {
  if (!f) return null
  if (f.status === 'Cancelada') return { tone: 'muted', texto: 'Cancelada' }
  if (Number(f.qtd_parcelas) === 0) return { tone: 'ok', texto: 'Recebida' }
  if (Number(f.saldo_devedor) === 0) return { tone: 'ok', texto: 'Quitada' }
  if (Number(f.saldo_vencido) > 0) return { tone: 'danger', texto: `Vencido ${brl(f.saldo_vencido)}` }
  return { tone: 'warn', texto: `Em aberto ${brl(f.saldo_devedor)}` }
}

export default function Vendas() {
  const { produtos, loading: pl, reload: reloadProdutos } = useProdutos()
  const vendasQ = useVendas()
  const finQ = useVendasFinanceiro()
  const parcelasQ = useParcelas()
  const clientesQ = useClientes()
  const { toast, confirm } = useFeedback()

  const [form, setForm] = useState(novoForm)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [busca, setBusca] = useState('')
  const [limite, setLimite] = useState(30)
  const [receber, setReceber] = useState(null)
  const [saldoAntigo, setSaldoAntigo] = useState(null)

  const vendas = vendasQ.data
  const fin = useMemo(() => new Map(finQ.data.map((f) => [f.id, f])), [finQ.data])
  const produto = produtos.find((x) => x.id === form.produtoId)
  const ativos = useMemo(() => vendas.filter((v) => v.status !== 'Cancelada'), [vendas])
  const totais = useMemo(() => ({
    fat: centavos(ativos.reduce((s, v) => s + Number(v.total), 0)),
    lucro: centavos(ativos.reduce((s, v) => s + Number(v.lucro), 0)),
  }), [ativos])

  const qtd = Number.parseInt(form.quantidade, 10)
  const preco = parseValor(form.preco)
  const totalVenda = Number.isInteger(qtd) && Number.isFinite(preco) ? centavos(qtd * preco) : 0
  const entrada = form.entrada === '' ? 0 : parseValor(form.entrada)
  const parcelado = Number.isFinite(entrada) ? centavos(totalVenda - entrada) : 0
  const lucroPrevisto = produto && totalVenda ? centavos(totalVenda - centavos(Number(produto.preco_custo) * qtd)) : null

  function set(campo, valor) {
    setForm((f) => {
      const novo = { ...f, [campo]: valor }
      if (campo === 'produtoId') {
        const p = produtos.find((x) => x.id === valor)
        novo.preco = p ? String(p.preco_venda) : ''
      }
      return novo
    })
  }

  async function submit(e) {
    e.preventDefault()
    setFormError('')
    if (!form.cliente.trim()) return setFormError('Informe o cliente.')
    if (!form.produtoId) return setFormError('Selecione o produto.')
    if (!Number.isInteger(qtd) || qtd < 1) return setFormError('Quantidade inválida.')
    if (produto && qtd > produto.estoque_atual) return setFormError(`Estoque insuficiente. Disponível: ${produto.estoque_atual}.`)
    if (!Number.isFinite(preco) || preco < 0) return setFormError('Preço inválido.')
    if (!form.data) return setFormError('Informe a data da venda.')
    const crediario = form.forma === 'Crediário'
    if (crediario) {
      if (!Number.isFinite(entrada) || entrada < 0) return setFormError('Entrada inválida.')
      if (entrada >= totalVenda) return setFormError('A entrada deve ser menor que o total da venda.')
      const erro = validarParcelas(parcelado, form.parc)
      if (erro) return setFormError(erro)
    }
    if (lucroPrevisto !== null && lucroPrevisto < 0) {
      const ok = await confirm({ titulo: 'Venda com prejuízo', mensagem: `O preço está abaixo do custo médio. O lucro desta venda será ${brl(lucroPrevisto)}. Registrar mesmo assim?`, confirmar: 'Registrar' })
      if (!ok) return
    }
    setSaving(true)
    const r = await registrarVendaCompleta({
      p_cliente: form.cliente.trim(),
      p_produto_id: form.produtoId,
      p_quantidade: qtd,
      p_preco_unitario: preco,
      p_data: form.data,
      p_status: form.status,
      p_forma_pagamento: form.forma,
      p_cliente_id: null,
      p_num_parcelas: crediario ? Number.parseInt(form.parc.quantidade, 10) : null,
      p_primeiro_vencimento: crediario && !form.parc.datasPersonalizadas ? form.parc.primeiroVencimento : null,
      p_vencimentos: crediario ? form.parc.datasPersonalizadas : null,
      p_entrada: crediario ? entrada : 0,
    })
    setSaving(false)
    if (r.error) return setFormError(friendlyError(r.error))
    toast(crediario ? `Venda registrada em ${form.parc.quantidade}x no crediário.` : 'Venda registrada.')
    setForm(novoForm())
    recarregar()
  }

  function recarregar() { vendasQ.reload(); finQ.reload(); parcelasQ.reload(); clientesQ.reload(); reloadProdutos() }

  async function cancel(v) {
    const f = fin.get(v.id)
    const temParcelas = Number(f?.qtd_parcelas) > 0
    const ok = await confirm({
      titulo: 'Cancelar venda',
      mensagem: `Cancelar a venda de ${brl(v.total)} para ${v.cliente}? As unidades voltam para o estoque${temParcelas ? ' e as parcelas em aberto serão canceladas' : ''}. A venda continua no histórico como "Cancelada".`,
      confirmar: 'Cancelar venda', perigo: true,
    })
    if (!ok) return
    const r = await cancelarVenda(v.id)
    if (r.error) return toast(friendlyError(r.error), 'error')
    toast('Venda cancelada e estoque devolvido.')
    recarregar()
  }

  const list = useMemo(() => {
    const q = busca.toLowerCase().trim()
    return q
      ? vendas.filter((v) => v.cliente.toLowerCase().includes(q) || v.venda_itens?.some((i) => i.produtos?.nome?.toLowerCase().includes(q)))
      : vendas
  }, [vendas, busca])

  const vendasParaSaldo = useMemo(() => {
    const prod = new Map(vendas.map((v) => [v.id, v.venda_itens?.[0]?.produtos?.nome]))
    return finQ.data.map((f) => ({ ...f, produto: prod.get(f.id) }))
  }, [vendas, finQ.data])

  const crediario = form.forma === 'Crediário'

  return (
    <div>
      <PageHeader title="Vendas" subtitle="Venda confirmada baixa o estoque automaticamente. Faturamento e lucro são contados uma única vez, na venda." />
      <ErrorAlert>{vendasQ.error || finQ.error}</ErrorAlert>

      <div className="stats-grid">
        <StatCard title="Faturamento" value={brl(totais.fat)} icon={Wallet} tone="indigo" hint="Todas as vendas não canceladas" />
        <StatCard title="Ticket médio" value={brl(ativos.length ? totais.fat / ativos.length : 0)} icon={TrendingUp} tone="green" />
        <StatCard title="Lucro" value={brl(totais.lucro)} icon={Coins} tone="amber" />
        <StatCard title="Pedidos" value={ativos.length} icon={ReceiptText} tone="red" />
      </div>

      <div className="card form-card">
        <h3>Registrar venda</h3>
        <form onSubmit={submit} noValidate>
          <div className="inline-form">
            <div className="form-group">
              <label htmlFor="v-cliente">Cliente *</label>
              <input id="v-cliente" list="lista-clientes" value={form.cliente} onChange={(e) => set('cliente', e.target.value)} autoComplete="off" />
              <datalist id="lista-clientes">{clientesQ.data.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
            </div>
            <div className="form-group">
              <label htmlFor="v-produto">Produto *</label>
              <select id="v-produto" value={form.produtoId} onChange={(e) => set('produtoId', e.target.value)}>
                <option value="">Selecione</option>
                {produtos.filter((p) => p.ativo !== false).map((p) => (
                  <option key={p.id} value={p.id} disabled={p.estoque_atual <= 0}>{p.nome} ({p.estoque_atual} un.)</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="v-qtd">Quantidade *</label>
              <input id="v-qtd" type="number" min="1" max={produto?.estoque_atual} value={form.quantidade} onChange={(e) => set('quantidade', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="v-preco">Preço unitário *</label>
              <input id="v-preco" inputMode="decimal" value={form.preco} onChange={(e) => set('preco', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="v-data">Data *</label>
              <input id="v-data" type="date" value={form.data} onChange={(e) => set('data', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="v-status">Status</label>
              <select id="v-status" value={form.status} onChange={(e) => set('status', e.target.value)}>{STATUS.map((s) => <option key={s}>{s}</option>)}</select>
            </div>
            <div className="form-group">
              <label htmlFor="v-forma">Forma de pagamento *</label>
              <select id="v-forma" value={form.forma} onChange={(e) => set('forma', e.target.value)}>{FORMAS_VENDA.map((f) => <option key={f}>{f}</option>)}</select>
            </div>
            {crediario && (
              <div className="form-group">
                <label htmlFor="v-entrada">Entrada (R$)</label>
                <input id="v-entrada" inputMode="decimal" value={form.entrada} onChange={(e) => set('entrada', e.target.value)} placeholder="0,00" />
              </div>
            )}
          </div>

          {crediario && (
            <ParcelasForm valorParcelado={parcelado > 0 ? parcelado : 0} value={form.parc} onChange={(parc) => setForm((f) => ({ ...f, parc }))} />
          )}

          <div className="form-summary">
            <span>Total: <strong>{brl(totalVenda)}</strong></span>
            {lucroPrevisto !== null && <span>Lucro previsto: <strong className={lucroPrevisto < 0 ? 'text-danger' : 'text-ok'}>{brl(lucroPrevisto)}</strong></span>}
            {crediario && <span>A receber: <strong>{brl(parcelado > 0 ? parcelado : 0)}</strong></span>}
            <button className="btn primary" disabled={saving || pl}><Plus size={16} />{saving ? 'Salvando...' : 'Salvar venda'}</button>
          </div>
          <ErrorAlert>{formError}</ErrorAlert>
        </form>
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="search"><Search size={17} /><input value={busca} onChange={(e) => { setBusca(e.target.value); setLimite(30) }} placeholder="Buscar cliente ou produto" aria-label="Buscar venda" /></div>
          <span className="muted">{list.length} registros</span>
        </div>
        {vendasQ.loading ? <Loading /> : !list.length ? <Empty icon={ReceiptText} texto="Nenhuma venda encontrada." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Cliente</th><th>Produto</th><th className="num">Qtd.</th><th className="num">Total</th><th className="num">Lucro</th><th>Data</th><th>Pagamento</th><th /></tr></thead>
              <tbody>
                {list.slice(0, limite).map((v) => {
                  const i = v.venda_itens?.[0]
                  const f = fin.get(v.id)
                  const sit = situacaoFinanceira(f)
                  return (
                    <tr key={v.id} className={v.status === 'Cancelada' ? 'riscado' : ''}>
                      <td data-label="Produto"><strong>{v.cliente}</strong><small>{v.status}</small></td>
                      <td data-label="Produto">{i?.produtos?.nome || '—'}</td>
                      <td data-label="Qtd." className="num">{i?.quantidade}</td>
                      <td data-label="Total" className="num">{brl(v.total)}</td>
                      <td data-label="Lucro" className="num">{brl(v.lucro)}</td>
                      <td data-label="Data">{dataBR(v.data)}</td>
                      <td data-label="Pagamento">
                        <small>{v.forma_pagamento || 'Não informada'}</small>
                        {sit && <Badge tone={sit.tone}>{sit.texto}</Badge>}
                      </td>
                      <td className="actions">
                        {f && Number(f.saldo_devedor) > 0 && (
                          <button type="button" className="icon-btn" title="Registrar recebimento" aria-label="Registrar recebimento" onClick={() => setReceber({ ...f, cliente_nome: v.cliente })}><HandCoins size={16} /></button>
                        )}
                        {f && v.status !== 'Cancelada' && Number(f.qtd_parcelas) === 0 && (
                          <button type="button" className="icon-btn" title="Cliente ainda deve? Registrar saldo em aberto" aria-label="Registrar saldo em aberto" onClick={() => setSaldoAntigo({ ...f, produto: i?.produtos?.nome })}><CalendarPlus size={16} /></button>
                        )}
                        {v.status !== 'Cancelada' && (
                          <button type="button" className="icon-btn danger" title="Cancelar venda" aria-label="Cancelar venda" onClick={() => cancel(v)}><Ban size={16} /></button>
                        )}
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

      {receber && (
        <ReceberModal venda={receber} parcelas={parcelasQ.data} onClose={() => setReceber(null)}
          onSaved={(msg) => { setReceber(null); toast(msg); recarregar() }} />
      )}
      {saldoAntigo && (
        <SaldoAntigoModal vendas={vendasParaSaldo} vendaInicial={saldoAntigo} onClose={() => setSaldoAntigo(null)}
          onSaved={(msg) => { setSaldoAntigo(null); toast(msg); recarregar() }} />
      )}
    </div>
  )
}
