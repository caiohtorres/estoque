import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Wallet, TrendingUp, HandCoins, ReceiptText, AlertTriangle, CalendarClock, Coins, Boxes, Trophy, Percent } from 'lucide-react'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, Tooltip, Legend, CategoryScale, LinearScale, BarElement } from 'chart.js'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import PeriodFilter from '../components/PeriodFilter'
import { Badge, ErrorAlert, Loading } from '../components/States'
import { useResumo } from '../hooks/useResumo'
import { useParcelas } from '../hooks/useOperacoes'
import { useProdutos } from '../hooks/useProdutos'
import { getPeriodRange, addDays, todayInput } from '../lib/date'
import { brl, dataBR, num, pct } from '../lib/format'
import { toneSituacao } from '../lib/parcelas'

ChartJS.register(Tooltip, Legend, CategoryScale, LinearScale, BarElement)

const inicial = () => { const r = getPeriodRange('tudo'); return { periodo: 'tudo', inicio: r.start, fim: r.end } }

/** Agrupa a série diária por mês quando o período é longo. */
function serieGrafico(porDia) {
  if (porDia.length <= 62) return porDia.map((d) => ({ label: dataBR(d.data).slice(0, 5), ...d }))
  const m = new Map()
  for (const d of porDia) {
    const k = d.data.slice(0, 7)
    const a = m.get(k) || { label: `${k.slice(5)}/${k.slice(0, 4)}`, faturamento: 0, lucro: 0 }
    a.faturamento += Number(d.faturamento); a.lucro += Number(d.lucro)
    m.set(k, a)
  }
  return [...m.values()]
}

export default function Dashboard() {
  const [periodo, setPeriodo] = useState(inicial)
  const { resumo: r, loading, error } = useResumo(periodo.inicio, periodo.fim)
  const parcelasQ = useParcelas()
  const { produtos } = useProdutos()
  const hoje = todayInput()

  const proximas = useMemo(() => parcelasQ.data
    .filter((p) => Number(p.saldo) > 0 && !p.cancelada && p.status_venda !== 'Cancelada' && p.vencimento <= addDays(hoje, 7))
    .slice(0, 8), [parcelasQ.data, hoje])
  const baixos = useMemo(() => produtos.filter((p) => p.ativo !== false && p.estoque_atual <= p.estoque_minimo)
    .sort((a, b) => a.estoque_atual - b.estoque_atual).slice(0, 8), [produtos])

  const serie = useMemo(() => serieGrafico(r?.por_dia || []), [r])

  const v = r?.vendas
  const margem = v && Number(v.faturamento) ? (Number(v.lucro) / Number(v.faturamento)) * 100 : 0

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Visão geral do negócio. Faturamento e lucro vêm das vendas; recebimentos não são somados de novo." />
      <PeriodFilter value={periodo} onChange={setPeriodo} />
      <ErrorAlert>{error}</ErrorAlert>
      {loading && !r ? <Loading /> : r && (
        <>
          <h4 className="section-title">Vendas no período</h4>
          <div className="stats-grid">
            <StatCard title="Faturamento" value={brl(v.faturamento)} icon={Wallet} tone="indigo" hint={`${v.quantidade} venda(s) · ${num(v.itens)} item(ns)`} />
            <StatCard title="Lucro" value={brl(v.lucro)} icon={TrendingUp} tone="green" hint={`Margem ${pct(margem)}`} />
            <StatCard title="Recebido no período" value={brl(r.recebimentos.total)} icon={HandCoins} tone="amber" hint={`À vista/entradas ${brl(r.recebimentos.a_vista_e_entradas)} + parcelas ${brl(r.recebimentos.parcelas)}`} />
            <StatCard title="Ticket médio" value={brl(v.quantidade ? v.faturamento / v.quantidade : 0)} icon={ReceiptText} tone="red" hint={`Custo das vendas ${brl(v.custo)}`} />
          </div>

          <h4 className="section-title">Situação atual</h4>
          <div className="stats-grid">
            <StatCard title="Contas a receber" value={brl(r.contas_a_receber.em_aberto)} icon={CalendarClock} tone="indigo" hint={`${r.contas_a_receber.clientes_devedores} cliente(s) · vence em 30 dias: ${brl(r.contas_a_receber.a_vencer_30_dias)}`} />
            <StatCard title="Contas vencidas" value={brl(r.contas_a_receber.vencido)} icon={AlertTriangle} tone="red" hint={`${r.contas_a_receber.parcelas_vencidas} parcela(s) em atraso`} />
            <StatCard title="Investido em estoque" value={brl(r.estoque.custo_total)} icon={Coins} tone="amber" hint={`${num(r.estoque.unidades)} unidade(s) · potencial ${brl(r.estoque.valor_venda_potencial)}`} />
            <StatCard title="Estoque crítico" value={`${r.estoque.sem_estoque} sem / ${r.estoque.estoque_baixo} baixo`} icon={Boxes} tone="red" hint={`${r.estoque.produtos_ativos} produtos ativos`} />
          </div>

          <div className="card pad">
            <h3>Faturamento e lucro {serie.length > 62 ? 'por mês' : 'por dia'}</h3>
            <div className="chart-wrap">
              {serie.some((d) => Number(d.faturamento) > 0) ? (
                <Bar
                  data={{ labels: serie.map((d) => d.label), datasets: [
                    { label: 'Faturamento', data: serie.map((d) => Number(d.faturamento)), backgroundColor: '#4f46e5', borderRadius: 5 },
                    { label: 'Lucro', data: serie.map((d) => Number(d.lucro)), backgroundColor: '#16a34a', borderRadius: 5 },
                  ] }}
                  options={{ responsive: true, maintainAspectRatio: false, scales: { y: { ticks: { callback: (x) => brl(x) } } }, plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${brl(c.raw)}` } } } }}
                />
              ) : <div className="empty-state"><p>Nenhuma venda no período.</p></div>}
            </div>
          </div>

          <div className="dashboard-grid two">
            <div className="card pad">
              <h3><Trophy size={17} /> Mais vendidos</h3>
              <ul className="low-list">
                {r.mais_vendidos.map((p) => <li key={p.produto_id}><span>{p.nome}</span><span><strong>{p.qtd} un.</strong> <small className="muted">{brl(p.faturamento)}</small></span></li>)}
                {!r.mais_vendidos.length && <li className="muted">Sem vendas no período.</li>}
              </ul>
            </div>
            <div className="card pad">
              <h3><Percent size={17} /> Maior margem de lucro</h3>
              <ul className="low-list">
                {r.maior_margem.map((p) => <li key={p.produto_id}><span>{p.nome}</span><span><strong>{pct(p.margem)}</strong> <small className="muted">lucro {brl(p.lucro)}</small></span></li>)}
                {!r.maior_margem.length && <li className="muted">Sem vendas no período.</li>}
              </ul>
            </div>
            <div className="card pad">
              <h3><CalendarClock size={17} /> Vencidas e próximos 7 dias</h3>
              <ul className="low-list">
                {proximas.map((p) => (
                  <li key={p.id}>
                    <span>{p.cliente_nome}<small className="muted"> · {p.numero}/{p.total_parcelas} · {dataBR(p.vencimento)}</small></span>
                    <span><strong>{brl(p.saldo)}</strong> <Badge tone={toneSituacao(p.situacao)}>{p.situacao}</Badge></span>
                  </li>
                ))}
                {!proximas.length && <li className="muted">Nada vencido ou vencendo nos próximos 7 dias.</li>}
              </ul>
              <Link to="/receber" className="card-link">Ver contas a receber →</Link>
            </div>
            <div className="card pad">
              <h3><AlertTriangle size={17} /> Estoque baixo</h3>
              <ul className="low-list">
                {baixos.map((p) => <li key={p.id}><span>{p.nome}</span><Badge tone={p.estoque_atual <= 0 ? 'danger' : 'warn'}>{p.estoque_atual} / mín. {p.estoque_minimo}</Badge></li>)}
                {!baixos.length && <li className="muted">Nenhum produto abaixo do mínimo.</li>}
              </ul>
              <Link to="/estoque" className="card-link">Ver estoque →</Link>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
