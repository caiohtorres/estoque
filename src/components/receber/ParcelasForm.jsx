import { useState } from 'react'
import { previaParcelas } from '../../lib/parcelas'
import { brl, dataBR } from '../../lib/format'

/**
 * Campos de parcelamento + prévia. Controlado pelo pai via `value`/`onChange`:
 * { quantidade, primeiroVencimento, datasPersonalizadas: string[] | null }
 */
export default function ParcelasForm({ valorParcelado, value, onChange }) {
  const [editarDatas, setEditarDatas] = useState(Boolean(value.datasPersonalizadas))
  const previa = previaParcelas(valorParcelado, value.quantidade, value.primeiroVencimento, value.datasPersonalizadas)

  function set(campo, v) {
    const novo = { ...value, [campo]: v }
    if (campo !== 'datasPersonalizadas' && editarDatas) {
      novo.datasPersonalizadas = previaParcelas(valorParcelado, novo.quantidade, novo.primeiroVencimento).map((p) => p.vencimento)
    }
    onChange(novo)
  }

  function alternarDatas(ativo) {
    setEditarDatas(ativo)
    onChange({ ...value, datasPersonalizadas: ativo ? previa.map((p) => p.vencimento) : null })
  }

  function mudarData(i, data) {
    const datas = [...(value.datasPersonalizadas || previa.map((p) => p.vencimento))]
    datas[i] = data
    onChange({ ...value, datasPersonalizadas: datas })
  }

  return (
    <div className="parcelas-box">
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="pf-qtd">Nº de parcelas *</label>
          <input id="pf-qtd" type="number" min="1" max="120" value={value.quantidade} onChange={(e) => set('quantidade', e.target.value)} />
        </div>
        <div className="form-group">
          <label htmlFor="pf-venc">1º vencimento *</label>
          <input id="pf-venc" type="date" value={value.primeiroVencimento} onChange={(e) => set('primeiroVencimento', e.target.value)} />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={editarDatas} onChange={(e) => alternarDatas(e.target.checked)} />
        Escolher a data de cada parcela
      </label>

      {previa.length > 0 ? (
        <div className="preview">
          <span className="preview-title">{previa.length}x · total parcelado {brl(valorParcelado)}</span>
          {previa.map((p, i) => (
            <div key={p.numero} className="preview-row">
              <span>Parcela {p.numero}</span>
              {editarDatas
                ? <input type="date" aria-label={`Vencimento da parcela ${p.numero}`} value={value.datasPersonalizadas?.[i] || ''} onChange={(e) => mudarData(i, e.target.value)} />
                : <span className="muted">{p.vencimento ? dataBR(p.vencimento) : 'sem data'}</span>}
              <strong>{brl(p.valor)}</strong>
            </div>
          ))}
        </div>
      ) : <p className="hint">Informe o valor e a quantidade de parcelas para ver a divisão.</p>}
    </div>
  )
}
