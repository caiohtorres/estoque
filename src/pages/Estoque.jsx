import { useMemo, useState } from 'react'
import { Boxes, PackageX, AlertTriangle, Coins, TrendingUp, Search, SlidersHorizontal, ArrowUpDown, History, Package, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import Modal from '../components/Modal'
import { Badge, Empty, ErrorAlert, Loading } from '../components/States'
import ProdutoDetalhe from '../components/estoque/ProdutoDetalhe'
import { useProdutos } from '../hooks/useProdutos'
import { useMovimentacoes } from '../hooks/useOperacoes'
import { useFeedback } from '../hooks/useFeedback'
import { ajustarEstoque } from '../lib/stock'
import { brl, centavos, dataBR, friendlyError, num, pct } from '../lib/format'
import { todayInput } from '../lib/date'
import { baixarCsv, csvNum } from '../lib/csv'
import { situacaoEstoque } from '../lib/estoque'

const POR_PAGINA = 25
const ORDENS = [
  { id: 'nome', label: 'Nome (A-Z)', fn: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR') },
  { id: 'qtd_desc', label: 'Maior quantidade', fn: (a, b) => b.estoque_atual - a.estoque_atual },
  { id: 'qtd_asc', label: 'Menor quantidade', fn: (a, b) => a.estoque_atual - b.estoque_atual },
  { id: 'preco_desc', label: 'Maior preço de venda', fn: (a, b) => b.preco_venda - a.preco_venda },
  { id: 'preco_asc', label: 'Menor preço de venda', fn: (a, b) => a.preco_venda - b.preco_venda },
  { id: 'investido', label: 'Maior valor investido', fn: (a, b) => b.investido - a.investido },
  { id: 'margem', label: 'Maior margem', fn: (a, b) => (b.margem ?? -999) - (a.margem ?? -999) },
]

export default function Estoque() {
  const { produtos: brutos, loading, error, reload } = useProdutos()
  const movQ = useMovimentacoes()
  const { toast } = useFeedback()

  const [aba, setAba] = useState('produtos')
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('')
  const [disp, setDisp] = useState('todos')
  const [mostrarInativos, setMostrarInativos] = useState(false)
  const [ordem, setOrdem] = useState('nome')
  const [pagina, setPagina] = useState(1)
  const [detalhe, setDetalhe] = useState(null)
  const [ajuste, setAjuste] = useState(null)

  // Valores derivados — somente leitura, nada é gravado por esta tela.
  const produtos = useMemo(() => brutos.map((p) => {
    const custo = Number(p.preco_custo)
    const venda = Number(p.preco_venda)
    const investido = Number(p.custo_estoque_total)
    const potencial = centavos(p.estoque_atual * venda)
    const semCusto = p.estoque_atual <= 0 && custo === 0 // sem estoque o custo médio fica zerado: não há margem real
    return { ...p, preco_custo: custo, preco_venda: venda, investido, potencial, semCusto, lucroPotencial: centavos(potencial - investido), margem: venda > 0 && !semCusto ? ((venda - custo) / venda) * 100 : null }
  }), [brutos])

  const ativos = useMemo(() => produtos.filter((p) => p.ativo !== false), [produtos])
  const categorias = useMemo(() => [...new Set(produtos.map((p) => p.categoria).filter(Boolean))].sort(), [produtos])

  const resumo = useMemo(() => ({
    unidades: ativos.reduce((s, p) => s + p.estoque_atual, 0),
    investido: centavos(ativos.reduce((s, p) => s + p.investido, 0)),
    potencial: centavos(ativos.reduce((s, p) => s + p.potencial, 0)),
    sem: ativos.filter((p) => p.estoque_atual <= 0).length,
    baixo: ativos.filter((p) => p.estoque_atual > 0 && p.estoque_atual <= p.estoque_minimo).length,
  }), [ativos])

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    const fn = ORDENS.find((o) => o.id === ordem)?.fn
    return produtos
      .filter((p) => mostrarInativos || p.ativo !== false)
      .filter((p) => !q || [p.nome, p.sku, p.categoria].some((v) => (v || '').toLowerCase().includes(q)))
      .filter((p) => !categoria || (categoria === '__sem' ? !p.categoria : p.categoria === categoria))
      .filter((p) => disp === 'todos' || (disp === 'com' ? p.estoque_atual > 0 : situacaoEstoque(p).id === disp))
      .sort(fn)
  }, [produtos, busca, categoria, disp, mostrarInativos, ordem])

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const visiveis = filtrados.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)
  const resetPagina = (fn) => (e) => { fn(e.target.type === 'checkbox' ? e.target.checked : e.target.value); setPagina(1) }

  function exportar() {
    baixarCsv(`estoque-${todayInput()}.csv`, [
      ['Produto', 'SKU', 'Categoria', 'Quantidade', 'Estoque mínimo', 'Custo médio', 'Preço de venda', 'Margem %', 'Valor investido', 'Valor potencial', 'Lucro potencial', 'Situação', 'Ativo'],
      ...filtrados.map((p) => [p.nome, p.sku || '', p.categoria || '', p.estoque_atual, p.estoque_minimo, csvNum(p.preco_custo), csvNum(p.preco_venda),
        p.margem === null ? '' : csvNum(p.margem), csvNum(p.investido), csvNum(p.potencial), csvNum(p.lucroPotencial), situacaoEstoque(p).texto, p.ativo ? 'Sim' : 'Não']),
    ])
  }

  return (
    <div>
      <PageHeader title="Estoque" subtitle="Situação atual de todos os produtos. Esta tela só consulta; quantidades mudam por compras, vendas ou ajuste.">
        <button type="button" className="btn ghost" onClick={exportar} disabled={!filtrados.length}><Download size={16} /> CSV</button>
        <button type="button" className="btn ghost" onClick={() => setAjuste({ produtoId: '' })}><SlidersHorizontal size={16} /> Ajustar estoque</button>
      </PageHeader>
      <ErrorAlert>{error}</ErrorAlert>

      <div className="stats-grid five">
        <StatCard title="Unidades em estoque" value={num(resumo.unidades)} icon={Boxes} tone="indigo" hint={`${ativos.length} produtos ativos`} />
        <StatCard title="Valor investido (custo)" value={brl(resumo.investido)} icon={Coins} tone="amber" />
        <StatCard title="Valor potencial de venda" value={brl(resumo.potencial)} icon={TrendingUp} tone="green" />
        <StatCard title="Lucro potencial estimado" value={brl(centavos(resumo.potencial - resumo.investido))} icon={TrendingUp} tone="green" hint="Se vender tudo pelo preço atual" />
        <StatCard title="Sem estoque / baixo" value={`${resumo.sem} / ${resumo.baixo}`} icon={AlertTriangle} tone="red" />
      </div>

      <div className="card">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={aba === 'produtos'} className={aba === 'produtos' ? 'active' : ''} onClick={() => setAba('produtos')}><Package size={16} /> Produtos</button>
          <button type="button" role="tab" aria-selected={aba === 'movimentos'} className={aba === 'movimentos' ? 'active' : ''} onClick={() => setAba('movimentos')}><History size={16} /> Movimentações</button>
        </div>

        {aba === 'produtos' ? (
          <>
            <div className="toolbar wrap">
              <div className="search"><Search size={17} /><input value={busca} onChange={resetPagina(setBusca)} placeholder="Buscar por nome, SKU ou categoria" aria-label="Buscar produto" /></div>
              <select className="select-inline" value={categoria} onChange={resetPagina(setCategoria)} aria-label="Categoria">
                <option value="">Todas as categorias</option>
                {categorias.map((c) => <option key={c}>{c}</option>)}
                <option value="__sem">Sem categoria</option>
              </select>
              <select className="select-inline" value={disp} onChange={resetPagina(setDisp)} aria-label="Disponibilidade">
                <option value="todos">Toda disponibilidade</option>
                <option value="com">Com estoque</option>
                <option value="ok">Acima do mínimo</option>
                <option value="baixo">Estoque baixo</option>
                <option value="sem">Sem estoque</option>
              </select>
              <label className="select-inline with-icon"><ArrowUpDown size={15} />
                <select value={ordem} onChange={resetPagina(setOrdem)} aria-label="Ordenar">{ORDENS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              </label>
              <label className="check"><input type="checkbox" checked={mostrarInativos} onChange={resetPagina(setMostrarInativos)} /> Mostrar inativos</label>
            </div>

            {loading ? <Loading /> : !filtrados.length ? <Empty icon={PackageX} texto="Nenhum produto encontrado com esses filtros." /> : (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Produto</th><th className="num">Qtd.</th><th className="num">Custo médio</th><th className="num">Preço venda</th><th className="num">Margem</th><th className="num">Investido</th><th className="num">Potencial</th><th>Situação</th></tr></thead>
                    <tbody>
                      {visiveis.map((p) => {
                        const s = situacaoEstoque(p)
                        return (
                          <tr key={p.id} className="clickable" onClick={() => setDetalhe(p)}>
                            <td data-label="Produto"><strong>{p.nome}</strong><small>{[p.sku, p.categoria].filter(Boolean).join(' · ') || 'Sem categoria'}{p.ativo === false ? ' · inativo' : ''}</small></td>
                            <td data-label="Qtd." className="num"><strong>{p.estoque_atual}</strong><small>mín. {p.estoque_minimo}</small></td>
                            <td data-label="Custo" className="num">{p.semCusto ? <span className="muted" title="Sem estoque: o custo médio é definido na próxima compra">—</span> : brl(p.preco_custo)}</td>
                            <td data-label="Venda" className="num">{brl(p.preco_venda)}</td>
                            <td data-label="Margem" className="num">{p.margem === null ? '—' : <span className={p.margem < 0 ? 'text-danger' : ''}>{pct(p.margem)}</span>}</td>
                            <td data-label="Investido" className="num">{brl(p.investido)}</td>
                            <td data-label="Potencial" className="num">{brl(p.potencial)}</td>
                            <td data-label="Situação"><Badge tone={s.tone}>{s.texto}</Badge></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="pagination">
                  <span className="muted">{filtrados.length} produto(s) · página {paginaAtual} de {totalPaginas}</span>
                  <div>
                    <button type="button" className="icon-btn" aria-label="Página anterior" disabled={paginaAtual <= 1} onClick={() => setPagina(paginaAtual - 1)}><ChevronLeft size={18} /></button>
                    <button type="button" className="icon-btn" aria-label="Próxima página" disabled={paginaAtual >= totalPaginas} onClick={() => setPagina(paginaAtual + 1)}><ChevronRight size={18} /></button>
                  </div>
                </div>
              </>
            )}
          </>
        ) : (
          movQ.loading ? <Loading /> : !movQ.data.length ? <Empty icon={History} texto="Nenhuma movimentação." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Produto</th><th>Tipo</th><th className="num">Qtd.</th><th className="num">Antes → Depois</th><th>Motivo</th><th>Data</th></tr></thead>
                <tbody>
                  {movQ.data.map((m) => (
                    <tr key={m.id}>
                      <td data-label="Produto"><strong>{m.produtos?.nome || '—'}</strong></td>
                      <td data-label="Tipo"><Badge tone={m.tipo === 'Entrada' ? 'ok' : m.tipo === 'Saída' ? 'warn' : 'info'}>{m.tipo}</Badge></td>
                      <td data-label="Qtd." className="num">{m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade}</td>
                      <td data-label="Saldo" className="num">{m.estoque_anterior} → {m.estoque_novo}</td>
                      <td data-label="Motivo">{m.motivo}</td>
                      <td data-label="Data">{dataBR(m.data)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {detalhe && <ProdutoDetalhe produto={detalhe} onClose={() => setDetalhe(null)} onAjustar={() => { setAjuste({ produtoId: detalhe.id }); setDetalhe(null) }} />}
      {ajuste && (
        <AjusteModal produtos={ativos} produtoIdInicial={ajuste.produtoId} onClose={() => setAjuste(null)}
          onSaved={(msg) => { setAjuste(null); toast(msg); reload(); movQ.reload() }} />
      )}
    </div>
  )
}

/** Ajuste manual de saldo (inventário, perda, uso próprio). Exige motivo e fica registrado. */
function AjusteModal({ produtos, produtoIdInicial, onClose, onSaved }) {
  const [produtoId, setProdutoId] = useState(produtoIdInicial)
  const p = produtos.find((x) => x.id === produtoId)
  const [novo, setNovo] = useState(p ? String(p.estoque_atual) : '')
  const [motivo, setMotivo] = useState('')
  const [data, setData] = useState(todayInput())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const n = Number.parseInt(novo, 10)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!p) return setError('Selecione o produto.')
    if (!Number.isInteger(n) || n < 0) return setError('O novo estoque deve ser um número inteiro, zero ou maior.')
    if (n === p.estoque_atual) return setError('O novo estoque é igual ao atual.')
    if (!motivo.trim()) return setError('Informe o motivo do ajuste.')
    setSaving(true)
    const r = await ajustarEstoque({ p_produto_id: p.id, p_estoque_novo: n, p_motivo: motivo.trim(), p_data: data })
    setSaving(false)
    if (r.error) return setError(friendlyError(r.error))
    onSaved(`Estoque de ${p.nome} ajustado para ${n}.`)
  }

  return (
    <Modal title="Ajustar estoque" onClose={onClose} onSubmit={submit}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={saving}>{saving ? 'Salvando...' : 'Confirmar ajuste'}</button></>}>
      <p className="hint" style={{ marginTop: 0, marginBottom: 14 }}>Use só para corrigir o saldo físico (contagem, perda, uso próprio). Compras e vendas já atualizam o estoque sozinhas. O ajuste fica registrado nas movimentações.</p>
      <div className="form-group">
        <label htmlFor="aj-prod">Produto *</label>
        <select id="aj-prod" value={produtoId} onChange={(e) => { setProdutoId(e.target.value); const x = produtos.find((q) => q.id === e.target.value); setNovo(x ? String(x.estoque_atual) : '') }}>
          <option value="">Selecione</option>
          {produtos.map((x) => <option key={x.id} value={x.id}>{x.nome} (atual: {x.estoque_atual})</option>)}
        </select>
      </div>
      <div className="form-row">
        <div className="form-group"><label htmlFor="aj-novo">Novo estoque *</label><input id="aj-novo" type="number" min="0" value={novo} onChange={(e) => setNovo(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="aj-data">Data *</label><input id="aj-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
      </div>
      {p && Number.isInteger(n) && n !== p.estoque_atual && <p className="hint">Diferença: {n - p.estoque_atual > 0 ? '+' : ''}{n - p.estoque_atual} unidade(s).</p>}
      <div className="form-group"><label htmlFor="aj-motivo">Motivo *</label><input id="aj-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: contagem física, avaria, uso próprio" /></div>
      <ErrorAlert>{error}</ErrorAlert>
    </Modal>
  )
}
