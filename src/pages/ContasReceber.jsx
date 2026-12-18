import { useMemo, useState } from 'react'
import { HandCoins, AlertTriangle, CalendarClock, Wallet, Search, Plus, Users, ListChecks, History, Download } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import { Badge, Empty, ErrorAlert, Loading } from '../components/States'
import ReceberModal from '../components/receber/ReceberModal'
import SaldoAntigoModal from '../components/receber/SaldoAntigoModal'
import ClienteDetalhe from '../components/receber/ClienteDetalhe'
import { useClientesSaldo, useParcelas, useRecebimentos, useVendas, useVendasFinanceiro } from '../hooks/useOperacoes'
import { useFeedback } from '../hooks/useFeedback'
import { cancelarParcelamento, estornarRecebimento } from '../lib/stock'
import { chaveDe, toneSituacao } from '../lib/parcelas'
import { brl, centavos, dataBR, friendlyError } from '../lib/format'
import { addDays, todayInput } from '../lib/date'
import { baixarCsv, csvNum } from '../lib/csv'

const FILTROS = [
  { id: 'abertas', label: 'Em aberto' },
  { id: 'Vencida', label: 'Vencidas' },
  { id: 'Parcialmente paga', label: 'Parcialmente pagas' },
  { id: 'Pendente', label: 'Pendentes' },
  { id: 'Paga', label: 'Pagas' },
  { id: 'todas', label: 'Todas' },
]

export default function ContasReceber() {
  const parcelasQ = useParcelas()
  const clientesQ = useClientesSaldo()
  const recebQ = useRecebimentos()
  const vendasFinQ = useVendasFinanceiro()
  const vendasQ = useVendas()
  const { toast, confirm } = useFeedback()

  const [aba, setAba] = useState('parcelas')
  const [filtro, setFiltro] = useState('abertas')
  const [busca, setBusca] = useState('')
  const [receber, setReceber] = useState(null) // { venda, parcela }
  const [saldoAntigo, setSaldoAntigo] = useState(false)
  const [clienteAberto, setClienteAberto] = useState(null)

  const parcelas = parcelasQ.data
  const hoje = todayInput()

  const recarregar = () => { parcelasQ.reload(); clientesQ.reload(); recebQ.reload(); vendasFinQ.reload() }

  // Vendas com nome do produto (para escolher venda antiga)
  const vendasComProduto = useMemo(() => {
    const prod = new Map(vendasQ.data.map((v) => [v.id, v.venda_itens?.[0]?.produtos?.nome]))
    return vendasFinQ.data.map((v) => ({ ...v, produto: prod.get(v.id) }))
  }, [vendasQ.data, vendasFinQ.data])

  const indicadores = useMemo(() => {
    const ativas = parcelas.filter((p) => !p.cancelada && p.status_venda !== 'Cancelada')
    const soma = (lista) => centavos(lista.reduce((s, p) => s + Number(p.saldo), 0))
    const inicioMes = `${hoje.slice(0, 7)}-01`
    const recebidoMes = recebQ.data.filter((r) => !r.estornado && r.data >= inicioMes && r.data <= hoje)
    return {
      aberto: soma(ativas),
      vencido: soma(ativas.filter((p) => p.vencimento < hoje)),
      prox30: soma(ativas.filter((p) => p.vencimento >= hoje && p.vencimento <= addDays(hoje, 30))),
      recebidoMes: centavos(recebidoMes.reduce((s, r) => s + Number(r.valor), 0)),
      qtdVencidas: ativas.filter((p) => p.situacao === 'Vencida').length,
      devedores: new Set(ativas.filter((p) => Number(p.saldo) > 0).map((p) => p.cliente_id || p.cliente_nome)).size,
    }
  }, [parcelas, recebQ.data, hoje])

  const parcelasFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return parcelas.filter((p) => {
      if (filtro === 'abertas' && !(Number(p.saldo) > 0 && !p.cancelada && p.status_venda !== 'Cancelada')) return false
      if (!['abertas', 'todas'].includes(filtro) && p.situacao !== filtro) return false
      if (filtro !== 'todas' && filtro !== 'Paga' && p.status_venda === 'Cancelada') return false
      return !q || (p.cliente_nome || '').toLowerCase().includes(q)
    })
  }, [parcelas, filtro, busca])

  const clientesFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return clientesQ.data.filter((c) => !q || (c.cliente_nome || '').toLowerCase().includes(q))
  }, [clientesQ.data, busca])

  const nomeVenda = useMemo(() => new Map(parcelas.map((p) => [p.venda_id, p.cliente_nome])), [parcelas])
  const recebFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return recebQ.data.filter((r) => !q || (nomeVenda.get(r.venda_id) || '').toLowerCase().includes(q))
  }, [recebQ.data, busca, nomeVenda])

  function abrirReceber(vendaId, clienteNome, parcela = null) {
    const venda = vendasFinQ.data.find((v) => v.id === vendaId)
    if (!venda) return toast('Venda não encontrada. Atualize a página.', 'error')
    setReceber({ venda: { ...venda, cliente_nome: clienteNome }, parcela })
  }

  async function estornar(r) {
    const motivo = await confirm({
      titulo: 'Estornar recebimento',
      mensagem: `Estornar o pagamento de ${brl(r.valor)} feito em ${dataBR(r.data)}? Se ele foi aplicado em mais de uma parcela, todas as partes desse pagamento serão estornadas. O registro fica guardado no histórico.`,
      confirmar: 'Estornar', perigo: true, pedirMotivo: true, rotuloMotivo: 'Motivo do estorno *',
    })
    if (!motivo) return
    const { error } = await estornarRecebimento(r.id, motivo)
    if (error) return toast(friendlyError(error), 'error')
    toast('Recebimento estornado.')
    recarregar()
  }

  async function cancelarParc(p) {
    const motivo = await confirm({
      titulo: 'Cancelar parcelamento',
      mensagem: `Cancelar todas as parcelas da venda de ${p.cliente_nome} (${dataBR(p.data_venda)})? Use só para corrigir um lançamento errado. A venda não é alterada e as parcelas ficam guardadas como canceladas.`,
      confirmar: 'Cancelar parcelamento', perigo: true, pedirMotivo: true,
    })
    if (!motivo) return
    const { error } = await cancelarParcelamento(p.venda_id, motivo)
    if (error) return toast(friendlyError(error), 'error')
    toast('Parcelamento cancelado.')
    recarregar()
  }

  function exportar() {
    baixarCsv(`contas-a-receber-${hoje}.csv`, [
      ['Cliente', 'Data da venda', 'Parcela', 'Vencimento', 'Valor', 'Pago', 'Saldo', 'Situação', 'Dias de atraso'],
      ...parcelasFiltradas.map((p) => [p.cliente_nome, dataBR(p.data_venda), `${p.numero}/${p.total_parcelas}`, dataBR(p.vencimento),
        csvNum(p.valor), csvNum(p.valor_pago), csvNum(p.saldo), p.situacao, p.dias_atraso]),
    ])
  }

  const erro = parcelasQ.error || clientesQ.error || recebQ.error || vendasFinQ.error
  const carregando = parcelasQ.loading || vendasFinQ.loading

  return (
    <div>
      <PageHeader title="Contas a receber" subtitle="Vendas no crediário, parcelas e pagamentos dos clientes.">
        <button type="button" className="btn ghost" onClick={exportar} disabled={!parcelasFiltradas.length}><Download size={16} /> CSV</button>
        <button type="button" className="btn primary" onClick={() => setSaldoAntigo(true)}><Plus size={16} /> Saldo de venda antiga</button>
      </PageHeader>
      <ErrorAlert>{erro}</ErrorAlert>

      <div className="stats-grid">
        <StatCard title="Total a receber" value={brl(indicadores.aberto)} icon={Wallet} tone="indigo" hint={`${indicadores.devedores} cliente(s) devendo`} />
        <StatCard title="Vencido" value={brl(indicadores.vencido)} icon={AlertTriangle} tone="red" hint={`${indicadores.qtdVencidas} parcela(s) em atraso`} />
        <StatCard title="Vence em 30 dias" value={brl(indicadores.prox30)} icon={CalendarClock} tone="amber" />
        <StatCard title="Recebido este mês" value={brl(indicadores.recebidoMes)} icon={HandCoins} tone="green" hint="Só parcelas (não inclui à vista)" />
      </div>

      <div className="card">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={aba === 'parcelas'} className={aba === 'parcelas' ? 'active' : ''} onClick={() => setAba('parcelas')}><ListChecks size={16} /> Parcelas</button>
          <button type="button" role="tab" aria-selected={aba === 'clientes'} className={aba === 'clientes' ? 'active' : ''} onClick={() => setAba('clientes')}><Users size={16} /> Clientes</button>
          <button type="button" role="tab" aria-selected={aba === 'recebimentos'} className={aba === 'recebimentos' ? 'active' : ''} onClick={() => setAba('recebimentos')}><History size={16} /> Recebimentos</button>
        </div>
        <div className="toolbar">
          <div className="search"><Search size={17} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" /></div>
          {aba === 'parcelas' && (
            <select className="select-inline" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar situação">
              {FILTROS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          )}
        </div>

        {carregando ? <Loading /> : aba === 'parcelas' ? (
          !parcelasFiltradas.length ? (
            <Empty icon={HandCoins} texto={parcelas.length ? 'Nenhuma parcela nesse filtro.' : 'Nenhuma venda no crediário ainda. Registre em Vendas (forma "Crediário") ou cadastre o saldo de uma venda antiga.'} />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Cliente</th><th>Parcela</th><th>Vencimento</th><th className="num">Valor</th><th className="num">Pago</th><th className="num">Saldo</th><th>Situação</th><th /></tr></thead>
                <tbody>
                  {parcelasFiltradas.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Produto"><button type="button" className="link-cell" onClick={() => setClienteAberto(clientesQ.data.find((c) => c.chave === chaveDe(p)) || null)}><strong>{p.cliente_nome}</strong></button><small>Venda de {dataBR(p.data_venda)} · {brl(p.total_venda)}{p.origem === 'saldo_anterior' ? ' · saldo anterior' : ''}</small></td>
                      <td data-label="Parcela">{p.numero}/{p.total_parcelas}</td>
                      <td data-label="Vencimento">{dataBR(p.vencimento)}</td>
                      <td data-label="Valor" className="num">{brl(p.valor)}</td>
                      <td data-label="Pago" className="num">{brl(p.valor_pago)}</td>
                      <td data-label="Saldo" className="num"><strong>{brl(p.saldo)}</strong></td>
                      <td data-label="Situação">
                        <Badge tone={toneSituacao(p.situacao)}>{p.situacao}</Badge>
                        {p.parcialmente_paga && p.situacao === 'Vencida' && <small>paga em parte</small>}
                        {p.dias_atraso > 0 && <small className="text-danger">{p.dias_atraso} dia(s) de atraso</small>}
                      </td>
                      <td className="actions">
                        {Number(p.saldo) > 0 && p.status_venda !== 'Cancelada' && (
                          <button type="button" className="btn primary sm" onClick={() => abrirReceber(p.venda_id, p.cliente_nome, p)}>Receber</button>
                        )}
                        {Number(p.valor_pago) === 0 && !p.cancelada && p.numero === 1 && (
                          <button type="button" className="icon-btn danger" title="Cancelar parcelamento (lançamento errado)" aria-label="Cancelar parcelamento" onClick={() => cancelarParc(p)}>×</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : aba === 'clientes' ? (
          !clientesFiltrados.length ? <Empty icon={Users} texto="Nenhum cliente com parcelas." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Cliente</th><th className="num">Parcelado</th><th className="num">Pago</th><th className="num">Saldo</th><th className="num">Vencido</th><th>Próx. vencimento</th><th /></tr></thead>
                <tbody>
                  {clientesFiltrados.map((c) => (
                    <tr key={c.chave}>
                      <td data-label="Produto"><strong>{c.cliente_nome}</strong><small>{c.vendas_parceladas} venda(s) parcelada(s)</small></td>
                      <td data-label="Parcelado" className="num">{brl(c.total_parcelado)}</td>
                      <td data-label="Pago" className="num">{brl(c.total_pago)}</td>
                      <td data-label="Saldo" className="num"><strong>{brl(c.saldo_devedor)}</strong></td>
                      <td data-label="Vencido" className="num">{Number(c.saldo_vencido) > 0 ? <span className="text-danger">{brl(c.saldo_vencido)}</span> : brl(0)}</td>
                      <td data-label="Próx. venc.">{c.proximo_vencimento ? dataBR(c.proximo_vencimento) : <Badge tone="ok">Quitado</Badge>}</td>
                      <td className="actions"><button type="button" className="btn ghost sm" onClick={() => setClienteAberto(c)}>Histórico</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          !recebFiltrados.length ? <Empty icon={History} texto="Nenhum recebimento registrado." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Cliente</th><th>Data</th><th>Forma</th><th className="num">Valor</th><th>Observação</th><th /></tr></thead>
                <tbody>
                  {recebFiltrados.map((r) => (
                    <tr key={r.id} className={r.estornado ? 'riscado' : ''}>
                      <td data-label="Produto"><strong>{nomeVenda.get(r.venda_id) || '—'}</strong></td>
                      <td data-label="Data">{dataBR(r.data)}</td>
                      <td data-label="Forma">{r.forma_pagamento}</td>
                      <td data-label="Valor" className="num"><strong>{brl(r.valor)}</strong></td>
                      <td data-label="Obs.">{r.estornado ? <Badge tone="muted">Estornado: {r.motivo_estorno}</Badge> : (r.observacao || '—')}</td>
                      <td className="actions">{!r.estornado && <button type="button" className="btn ghost sm" onClick={() => estornar(r)}>Estornar</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {receber && (
        <ReceberModal
          venda={receber.venda}
          parcelas={parcelas}
          parcelaInicial={receber.parcela}
          onClose={() => setReceber(null)}
          onSaved={(msg) => { setReceber(null); toast(msg); recarregar() }}
        />
      )}
      {saldoAntigo && (
        <SaldoAntigoModal
          vendas={vendasComProduto}
          onClose={() => setSaldoAntigo(false)}
          onSaved={(msg) => { setSaldoAntigo(false); toast(msg); recarregar() }}
        />
      )}
      {clienteAberto && (
        <ClienteDetalhe
          cliente={clienteAberto}
          parcelas={parcelas}
          recebimentos={recebQ.data}
          onClose={() => setClienteAberto(null)}
          onReceber={(v) => { setClienteAberto(null); abrirReceber(v.id, v.cliente_nome) }}
          onEstornar={(r) => { setClienteAberto(null); estornar(r) }}
        />
      )}
    </div>
  )
}
