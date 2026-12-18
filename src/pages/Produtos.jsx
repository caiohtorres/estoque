import { useMemo, useState } from 'react'
import { Plus, Search, Pencil, Power, Package } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import { Badge, Empty, ErrorAlert, Loading } from '../components/States'
import { supabase } from '../lib/supabase'
import { brl, friendlyError, parseValor, pct } from '../lib/format'
import { useProdutos } from '../hooks/useProdutos'
import { useFeedback } from '../hooks/useFeedback'
import { situacaoEstoque } from '../lib/estoque'

const VAZIO = { nome: '', sku: '', categoria: '', preco_custo: '', preco_venda: '', estoque_minimo: '0' }

function ProdutoModal({ produto, categorias, onClose, onSaved }) {
  const editando = Boolean(produto?.id)
  const [form, setForm] = useState(editando ? {
    nome: produto.nome || '', sku: produto.sku || '', categoria: produto.categoria || '',
    preco_custo: String(produto.preco_custo ?? ''), preco_venda: String(produto.preco_venda ?? ''), estoque_minimo: String(produto.estoque_minimo ?? 0),
  } : VAZIO)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    setError('')
    const custo = form.preco_custo === '' ? 0 : parseValor(form.preco_custo)
    const venda = parseValor(form.preco_venda)
    const min = Number.parseInt(form.estoque_minimo || '0', 10)
    if (!form.nome.trim()) return setError('Informe o nome do produto.')
    if (!editando && (!Number.isFinite(custo) || custo < 0)) return setError('Informe um custo inicial válido.')
    if (!Number.isFinite(venda) || venda < 0) return setError('Informe um preço de venda válido.')
    if (!Number.isInteger(min) || min < 0) return setError('Estoque mínimo inválido.')
    setSaving(true)
    const payload = { nome: form.nome.trim(), sku: form.sku.trim() || null, categoria: form.categoria.trim() || null, preco_venda: venda, estoque_minimo: min }
    if (!editando) payload.preco_custo = custo
    const r = editando
      ? await supabase.from('produtos').update(payload).eq('id', produto.id)
      : await supabase.from('produtos').insert(payload)
    setSaving(false)
    if (r.error) return setError(friendlyError(r.error))
    onSaved(editando ? 'Produto atualizado.' : 'Produto cadastrado.')
  }

  return (
    <Modal title={editando ? 'Editar produto' : 'Novo produto'} onClose={onClose} onSubmit={submit}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar produto'}</button></>}>
      <div className="form-group"><label htmlFor="p-nome">Nome *</label><input id="p-nome" value={form.nome} onChange={set('nome')} autoFocus /></div>
      <div className="form-row">
        <div className="form-group"><label htmlFor="p-sku">SKU</label><input id="p-sku" value={form.sku} onChange={set('sku')} /></div>
        <div className="form-group">
          <label htmlFor="p-cat">Categoria</label>
          <input id="p-cat" list="p-categorias" value={form.categoria} onChange={set('categoria')} />
          <datalist id="p-categorias">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="p-custo">{editando ? 'Custo médio atual (R$)' : 'Custo inicial (R$)'}</label>
          <input id="p-custo" inputMode="decimal" value={form.preco_custo} onChange={set('preco_custo')} readOnly={editando} />
        </div>
        <div className="form-group"><label htmlFor="p-venda">Preço de venda (R$) *</label><input id="p-venda" inputMode="decimal" value={form.preco_venda} onChange={set('preco_venda')} /></div>
      </div>
      <div className="form-group"><label htmlFor="p-min">Estoque mínimo</label><input id="p-min" type="number" min="0" value={form.estoque_minimo} onChange={set('estoque_minimo')} /></div>
      <div className="hint">O estoque e o custo médio mudam apenas por compras recebidas, vendas e ajustes.</div>
      <ErrorAlert>{error}</ErrorAlert>
    </Modal>
  )
}

export default function Produtos() {
  const { produtos, loading, error, reload } = useProdutos()
  const { toast, confirm } = useFeedback()
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState('ativos')
  const [modal, setModal] = useState(null)

  const categorias = useMemo(() => [...new Set(produtos.map((p) => p.categoria).filter(Boolean))].sort(), [produtos])
  const list = useMemo(() => {
    const q = busca.toLowerCase().trim()
    return produtos
      .filter((p) => status === 'todos' || (status === 'ativos' ? p.ativo !== false : p.ativo === false))
      .filter((p) => !q || [p.nome, p.sku, p.categoria].some((v) => (v || '').toLowerCase().includes(q)))
  }, [produtos, busca, status])

  async function alternar(p) {
    const ativar = !p.ativo
    const ok = await confirm({
      titulo: ativar ? 'Ativar produto' : 'Desativar produto',
      mensagem: ativar
        ? `Ativar "${p.nome}"? Ele volta a aparecer em compras e vendas.`
        : `Desativar "${p.nome}"? Ele some das novas compras e vendas, mas todo o histórico é mantido. Produtos não são apagados.`,
      confirmar: ativar ? 'Ativar' : 'Desativar', perigo: !ativar,
    })
    if (!ok) return
    const r = await supabase.from('produtos').update({ ativo: ativar }).eq('id', p.id)
    if (r.error) return toast(friendlyError(r.error), 'error')
    toast(ativar ? 'Produto ativado.' : 'Produto desativado.')
    reload()
  }

  return (
    <div>
      <PageHeader title="Produtos" subtitle="Catálogo e preços. O saldo é controlado pelo estoque.">
        <button type="button" className="btn primary" onClick={() => setModal({})}><Plus size={18} />Novo produto</button>
      </PageHeader>
      <ErrorAlert>{error}</ErrorAlert>
      <div className="card">
        <div className="toolbar">
          <div className="search"><Search size={17} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, SKU ou categoria" aria-label="Buscar produto" /></div>
          <select className="select-inline" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="ativos">Ativos</option><option value="inativos">Inativos</option><option value="todos">Todos</option>
          </select>
          <span className="muted">{list.length} produtos</span>
        </div>
        {loading ? <Loading /> : !list.length ? <Empty icon={Package} texto="Nenhum produto encontrado." /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Produto</th><th>SKU</th><th>Categoria</th><th className="num">Custo</th><th className="num">Venda</th><th className="num">Margem</th><th className="num">Estoque</th><th /></tr></thead>
              <tbody>
                {list.map((p) => {
                  const semCusto = p.estoque_atual <= 0 && Number(p.preco_custo) === 0
                  const margem = Number(p.preco_venda) > 0 && !semCusto ? ((p.preco_venda - p.preco_custo) / p.preco_venda) * 100 : null
                  return (
                    <tr key={p.id}>
                      <td data-label="Produto"><strong>{p.nome}</strong>{p.ativo === false && <Badge tone="muted">Inativo</Badge>}</td>
                      <td data-label="SKU">{p.sku || '—'}</td>
                      <td data-label="Categoria">{p.categoria || '—'}</td>
                      <td data-label="Custo" className="num">{semCusto ? <span className="muted">—</span> : brl(p.preco_custo)}</td>
                      <td data-label="Venda" className="num">{brl(p.preco_venda)}</td>
                      <td data-label="Margem" className="num">{margem === null ? '—' : pct(margem)}</td>
                      <td data-label="Estoque" className="num"><Badge tone={situacaoEstoque(p).tone}>{p.estoque_atual}</Badge></td>
                      <td className="actions">
                        <button type="button" className="icon-btn" title="Editar" aria-label="Editar" onClick={() => setModal(p)}><Pencil size={16} /></button>
                        <button type="button" className={`icon-btn ${p.ativo ? 'danger' : ''}`} title={p.ativo ? 'Desativar' : 'Ativar'} aria-label={p.ativo ? 'Desativar' : 'Ativar'} onClick={() => alternar(p)}><Power size={16} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modal && <ProdutoModal produto={modal.id ? modal : null} categorias={categorias} onClose={() => setModal(null)} onSaved={(msg) => { setModal(null); toast(msg); reload() }} />}
    </div>
  )
}
