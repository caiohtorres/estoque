import { useMemo, useState } from 'react'
import { Download, ReceiptText, TrendingUp, ShoppingCart, BarChart3, HandCoins, Boxes } from 'lucide-react'
import { Doughnut, Bar } from 'react-chartjs-2'
import { Chart as ChartJS, ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement } from 'chart.js'
import PageHeader from '../components/PageHeader'
import PeriodFilter from '../components/PeriodFilter'
import StatCard from '../components/StatCard'
import { Badge, ErrorAlert, Loading } from '../components/States'
import { useProdutos } from '../hooks/useProdutos'
import { useParcelas, useRecebimentos, useVendas, useVendasFinanceiro } from '../hooks/useOperacoes'
import { useResumo } from '../hooks/useResumo'
import { brl, centavos, dataBR, num, pct } from '../lib/format'
import { getPeriodRange } from '../lib/date'
import { baixarCsv, csvNum } from '../lib/csv'
import { toneSituacao } from '../lib/parcelas'
import { situacaoEstoque } from '../lib/estoque'

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement)
const CORES = ['#4f46e5', '#16a34a', '#f59e0b', '#ec4899', '#0ea5e9', '#8b5cf6', '#64748b', '#14b8a6']
const inicial = () => { const r = getPeriodRange('mes'); return { periodo: 'mes', inicio: r.start, fim: r.end } }

export default function Relatorios() {
  const [aba, setAba] = useState('vendas')
  const [periodo, setPeriodo] = useState(inicial)
  const { inicio, fim } = periodo
  const vendasQ = useVendas()
  const finQ = useVendasFinanceiro()
  const parcelasQ = useParcelas()
  const recebQ = useRecebimentos()
  const { produtos, error: pe } = useProdutos()
  const { resumo: r, error: re } = useResumo(inicio, fim)

  const fin = useMemo(() => new Map(finQ.data.map((f) => [f.id, f])), [finQ.data])
  const vendasPeriodo = useMemo(() => (inicio > fim ? [] : vendasQ.data.filter((v) => v.status !== 'Cancelada' && v.data >= inicio && v.data <= fim)), [vendasQ.data, inicio, fim])

  const totais = useMemo(() => {
    const faturamento = centavos(vendasPeriodo.reduce((s, v) => s + Number(v.total), 0))
    const lucro = centavos(vendasPeriodo.reduce((s, v) => s + Number(v.lucro), 0))
    const custo = centavos(vendasPeriodo.reduce((s, v) => s + Number(v.custo_total), 0))
    const itens = vendasPeriodo.reduce((s, v) => s + (v.venda_itens || []).reduce((q, i) => q + Number(i.quantidade), 0), 0)
    return { faturamento, lucro, custo, itens, pedidos: vendasPeriodo.length, margem: faturamento ? (lucro / faturamento) * 100 : 0 }
  }, [vendasPeriodo])

  const porDia = useMemo(() => {
    const m = new Map()
    for (const v of vendasPeriodo) {
      const a = m.get(v.data) || { data: v.data, faturamento: 0, custo: 0, lucro: 0, pedidos: 0 }
      a.faturamento += Number(v.total); a.custo += Number(v.custo_total); a.lucro += Number(v.lucro); a.pedidos += 1
      m.set(v.data, a)
    }
    return [...m.values()].sort((a, b) => b.data.localeCompare(a.data))
  }, [vendasPeriodo])

  const categorias = useMemo(() => {
    const m = {}
    for (const v of vendasPeriodo) for (const i of v.venda_itens || []) {
      const k = i.produtos?.categoria || 'Sem categoria'
      m[k] = (m[k] || 0) + Number(i.total)
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [vendasPeriodo])

  const porForma = useMemo(() => Object.entries(r?.vendas?.por_forma || {}).sort((a, b) => b[1] - a[1]), [r])

  const recebPeriodo = useMemo(() => recebQ.data.filter((x) => !x.estornado && x.data >= inicio && x.data <= fim), [recebQ.data, inicio, fim])
  const nomeVenda = useMemo(() => new Map(parcelasQ.data.map((p) => [p.venda_id, p.cliente_nome])), [parcelasQ.data])
  const vencidas = useMemo(() => parcelasQ.data.filter((p) => p.situacao === 'Vencida' && p.status_venda !== 'Cancelada'), [parcelasQ.data])

  const estoque = useMemo(() => produtos.filter((p) => p.ativo !== false).map((p) => ({
    ...p, investido: Number(p.custo_estoque_total), potencial: centavos(p.estoque_atual * Number(p.preco_venda)),
  })).sort((a, b) => b.investido - a.investido), [produtos])
  const estoqueCat = useMemo(() => {
    const m = {}
    for (const p of estoque) {
      const k = p.categoria || 'Sem categoria'
      m[k] = m[k] || { categoria: k, unidades: 0, investido: 0, potencial: 0 }
      m[k].unidades += p.estoque_atual; m[k].investido += p.investido; m[k].potencial += p.potencial
    }
    return Object.values(m).sort((a, b) => b.investido - a.investido)
  }, [estoque])

  function exportar() {
    const per = `${dataBR(inicio)} a ${dataBR(fim)}`
    if (aba === 'vendas') {
      baixarCsv(`relatorio-vendas-${inicio}-${fim}.csv`, [
        ['Relatório de vendas', per], [],
        ['Data', 'Cliente', 'Produto', 'Qtd.', 'Total', 'Custo', 'Lucro', 'Forma de pagamento', 'Status', 'Recebido', 'A receber'],
        ...vendasPeriodo.map((v) => {
          const f = fin.get(v.id); const i = v.venda_itens?.[0]
          return [dataBR(v.data), v.cliente, i?.produtos?.nome, i?.quantidade, csvNum(v.total), csvNum(v.custo_total), csvNum(v.lucro), v.forma_pagamento || 'Não informada', v.status, csvNum(f?.valor_recebido), csvNum(f?.saldo_devedor)]
        }),
        [], ['TOTAL', '', '', totais.itens, csvNum(totais.faturamento), csvNum(totais.custo), csvNum(totais.lucro)],
      ])
    } else if (aba === 'receber') {
      baixarCsv(`relatorio-recebimentos-${inicio}-${fim}.csv`, [
        ['Recebimentos de parcelas', per], [],
        ['Data', 'Cliente', 'Forma', 'Valor', 'Observação'],
        ...recebPeriodo.map((x) => [dataBR(x.data), nomeVenda.get(x.venda_id), x.forma_pagamento, csvNum(x.valor), x.observacao || '']),
        [], ['Parcelas vencidas (posição atual)'],
        ['Cliente', 'Parcela', 'Vencimento', 'Saldo', 'Dias de atraso'],
        ...vencidas.map((p) => [p.cliente_nome, `${p.numero}/${p.total_parcelas}`, dataBR(p.vencimento), csvNum(p.saldo), p.dias_atraso]),
      ])
    } else {
      baixarCsv(`relatorio-estoque.csv`, [
        ['Produto', 'Categoria', 'Quantidade', 'Mínimo', 'Custo médio', 'Preço venda', 'Investido', 'Potencial', 'Situação'],
        ...estoque.map((p) => [p.nome, p.categoria || '', p.estoque_atual, p.estoque_minimo, csvNum(p.preco_custo), csvNum(p.preco_venda), csvNum(p.investido), csvNum(p.potencial), situacaoEstoque(p).texto]),
      ])
    }
  }

  const loading = vendasQ.loading || !r
  const error = vendasQ.error || pe || re || parcelasQ.error

  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Vendas, contas a receber e estoque por período.">
        <button type="button" className="btn primary" onClick={exportar}><Download size={16} /> Exportar CSV</button>
      </PageHeader>
      <ErrorAlert>{error}</ErrorAlert>

      <div className="tabs page-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={aba === 'vendas'} className={aba === 'vendas' ? 'active' : ''} onClick={() => setAba('vendas')}><BarChart3 size={16} /> Vendas e lucro</button>
        <button type="button" role="tab" aria-selected={aba === 'receber'} className={aba === 'receber' ? 'active' : ''} onClick={() => setAba('receber')}><HandCoins size={16} /> Financeiro</button>
        <button type="button" role="tab" aria-selected={aba === 'estoque'} className={aba === 'estoque' ? 'active' : ''} onClick={() => setAba('estoque')}><Boxes size={16} /> Estoque</button>
      </div>

      {aba !== 'estoque' && <PeriodFilter value={periodo} onChange={setPeriodo} />}

      {loading ? <Loading /> : aba === 'vendas' ? (
        <>
          <div className="stats-grid">
            <StatCard title="Faturamento" value={brl(totais.faturamento)} icon={ReceiptText} tone="indigo" />
            <StatCard title="Lucro" value={brl(totais.lucro)} icon={TrendingUp} tone="green" />
            <StatCard title="Custo das vendas" value={brl(totais.custo)} icon={ShoppingCart} tone="amber" />
            <StatCard title="Margem" value={pct(totais.margem)} icon={BarChart3} tone="red" />
          </div>
          <div className="card pad period-summary">
            <div><span>Pedidos</span><strong>{totais.pedidos}</strong></div>
            <div><span>Itens vendidos</span><strong>{num(totais.itens)}</strong></div>
            <div><span>Ticket médio</span><strong>{brl(totais.pedidos ? totais.faturamento / totais.pedidos : 0)}</strong></div>
            <div><span>Lucro por item</span><strong>{brl(totais.itens ? totais.lucro / totais.itens : 0)}</strong></div>
          </div>
          <div className="card pad">
            <h3>Lucro por dia</h3>
            <div className="chart-wrap">
              {porDia.length ? (
                <Bar data={{ labels: [...porDia].reverse().map((x) => dataBR(x.data)), datasets: [
                  { label: 'Faturamento', data: [...porDia].reverse().map((x) => x.faturamento), backgroundColor: '#4f46e5', borderRadius: 6 },
                  { label: 'Lucro', data: [...porDia].reverse().map((x) => x.lucro), backgroundColor: '#16a34a', borderRadius: 6 },
                ] }} options={{ responsive: true, maintainAspectRatio: false, scales: { y: { ticks: { callback: (x) => brl(x) } } } }} />
              ) : <div className="empty-state"><p>Nenhuma venda no período selecionado.</p></div>}
            </div>
          </div>
          <div className="chart-grid">
            <div className="card pad"><h3>Faturamento por categoria</h3><div className="chart-wrap">
              {categorias.length ? <Doughnut data={{ labels: categorias.map(([l]) => l), datasets: [{ data: categorias.map(([, x]) => x), backgroundColor: CORES }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }} /> : <div className="empty-state"><p>Sem vendas no período.</p></div>}
            </div></div>
            <div className="card pad"><h3>Resumo diário</h3><div className="table-wrap"><table className="table compact">
              <thead><tr><th>Data</th><th className="num">Pedidos</th><th className="num">Faturamento</th><th className="num">Lucro</th></tr></thead>
              <tbody>{porDia.map((x) => <tr key={x.data}><td data-label="Data">{dataBR(x.data)}</td><td data-label="Pedidos" className="num">{x.pedidos}</td><td data-label="Faturamento" className="num">{brl(x.faturamento)}</td><td data-label="Lucro" className="num"><strong>{brl(x.lucro)}</strong></td></tr>)}
                {!porDia.length && <tr><td colSpan="4" className="muted">Sem dados.</td></tr>}</tbody>
            </table></div></div>
          </div>
        </>
      ) : aba === 'receber' ? (
        <>
          <div className="stats-grid">
            <StatCard title="Faturamento do período" value={brl(r.vendas.faturamento)} icon={ReceiptText} tone="indigo" hint={`À vista ${brl(r.vendas.a_vista)} · parcelado ${brl(r.vendas.parcelado)}`} />
            <StatCard title="Recebido no período" value={brl(r.recebimentos.total)} icon={HandCoins} tone="green" hint={`Parcelas: ${brl(r.recebimentos.parcelas)}`} />
            <StatCard title="A receber (hoje)" value={brl(r.contas_a_receber.em_aberto)} icon={HandCoins} tone="amber" />
            <StatCard title="Vencido (hoje)" value={brl(r.contas_a_receber.vencido)} icon={HandCoins} tone="red" hint={`${r.contas_a_receber.parcelas_vencidas} parcela(s)`} />
          </div>
          <p className="hint" style={{ marginBottom: 16 }}>Faturamento e lucro pertencem à venda. "Recebido" mostra só o dinheiro que entrou no período (à vista e entradas das vendas do período + parcelas pagas no período). Uma coisa não soma na outra.</p>
          <div className="chart-grid">
            <div className="card pad"><h3>Vendas por forma de pagamento</h3><div className="table-wrap"><table className="table compact">
              <thead><tr><th>Forma</th><th className="num">Total vendido</th><th className="num">%</th></tr></thead>
              <tbody>{porForma.map(([f, t]) => <tr key={f}><td data-label="Forma">{f}</td><td data-label="Total" className="num">{brl(t)}</td><td data-label="%" className="num">{pct(Number(r.vendas.faturamento) ? (t / r.vendas.faturamento) * 100 : 0)}</td></tr>)}
                {!porForma.length && <tr><td colSpan="3" className="muted">Sem vendas no período.</td></tr>}</tbody>
            </table></div><p className="hint">Vendas anteriores a esta versão aparecem como "Não informada".</p></div>
            <div className="card pad"><h3>Recebimentos de parcelas no período</h3><div className="table-wrap"><table className="table compact">
              <thead><tr><th>Data</th><th>Cliente</th><th>Forma</th><th className="num">Valor</th></tr></thead>
              <tbody>{recebPeriodo.map((x) => <tr key={x.id}><td data-label="Data">{dataBR(x.data)}</td><td data-label="Cliente">{nomeVenda.get(x.venda_id)}</td><td data-label="Forma">{x.forma_pagamento}</td><td data-label="Valor" className="num">{brl(x.valor)}</td></tr>)}
                {!recebPeriodo.length && <tr><td colSpan="4" className="muted">Nenhum recebimento no período.</td></tr>}</tbody>
            </table></div></div>
          </div>
          <div className="card pad" style={{ marginTop: 20 }}><h3>Parcelas vencidas (posição de hoje)</h3><div className="table-wrap"><table className="table compact">
            <thead><tr><th>Cliente</th><th>Parcela</th><th>Vencimento</th><th className="num">Saldo</th><th>Atraso</th></tr></thead>
            <tbody>{vencidas.map((p) => <tr key={p.id}><td data-label="Cliente">{p.cliente_nome}</td><td data-label="Parcela">{p.numero}/{p.total_parcelas}</td><td data-label="Vencimento">{dataBR(p.vencimento)}</td><td data-label="Saldo" className="num">{brl(p.saldo)}</td><td data-label="Atraso"><Badge tone={toneSituacao('Vencida')}>{p.dias_atraso} dia(s)</Badge></td></tr>)}
              {!vencidas.length && <tr><td colSpan="5" className="muted">Nenhuma parcela vencida.</td></tr>}</tbody>
          </table></div></div>
        </>
      ) : (
        <>
          <div className="stats-grid">
            <StatCard title="Investido (custo)" value={brl(r.estoque.custo_total)} icon={Boxes} tone="amber" />
            <StatCard title="Valor potencial de venda" value={brl(r.estoque.valor_venda_potencial)} icon={TrendingUp} tone="green" />
            <StatCard title="Lucro potencial" value={brl(centavos(r.estoque.valor_venda_potencial - r.estoque.custo_total))} icon={TrendingUp} tone="indigo" />
            <StatCard title="Sem estoque / baixo" value={`${r.estoque.sem_estoque} / ${r.estoque.estoque_baixo}`} icon={Boxes} tone="red" />
          </div>
          <div className="card pad"><h3>Estoque por categoria</h3><div className="table-wrap"><table className="table compact">
            <thead><tr><th>Categoria</th><th className="num">Unidades</th><th className="num">Investido</th><th className="num">Potencial</th></tr></thead>
            <tbody>{estoqueCat.map((c) => <tr key={c.categoria}><td data-label="Categoria">{c.categoria}</td><td data-label="Unidades" className="num">{c.unidades}</td><td data-label="Investido" className="num">{brl(c.investido)}</td><td data-label="Potencial" className="num">{brl(c.potencial)}</td></tr>)}</tbody>
          </table></div></div>
          <div className="card pad" style={{ marginTop: 20 }}><h3>Produtos com estoque (maior valor investido primeiro)</h3><div className="table-wrap"><table className="table compact">
            <thead><tr><th>Produto</th><th className="num">Qtd.</th><th className="num">Investido</th><th className="num">Potencial</th><th>Situação</th></tr></thead>
            <tbody>{estoque.filter((p) => p.estoque_atual > 0).map((p) => <tr key={p.id}><td data-label="Produto">{p.nome}</td><td data-label="Qtd." className="num">{p.estoque_atual}</td><td data-label="Investido" className="num">{brl(p.investido)}</td><td data-label="Potencial" className="num">{brl(p.potencial)}</td><td data-label="Situação"><Badge tone={situacaoEstoque(p).tone}>{situacaoEstoque(p).texto}</Badge></td></tr>)}</tbody>
          </table></div></div>
        </>
      )}
    </div>
  )
}
