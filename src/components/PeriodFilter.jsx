import { CalendarDays } from 'lucide-react'
import { PERIODOS, getPeriodRange } from '../lib/date'
import { dataBR } from '../lib/format'

/** Filtro de período compartilhado (Dashboard e Relatórios). */
export default function PeriodFilter({ value, onChange }) {
  const { periodo, inicio, fim } = value
  const invalido = inicio > fim

  function escolher(id) {
    const r = getPeriodRange(id)
    onChange({ periodo: id, inicio: r.start, fim: r.end })
  }

  return (
    <div className="card pad report-filters">
      <div className="report-filter-title">
        <CalendarDays size={20} />
        <div>
          <strong>Período</strong>
          <span>{invalido ? 'A data inicial não pode ser maior que a final.' : `${dataBR(inicio)} até ${dataBR(fim)}`}</span>
        </div>
      </div>
      <div className="period-buttons">
        {PERIODOS.map((p) => (
          <button key={p.id} type="button" className={`btn ${periodo === p.id ? 'primary' : 'ghost'}`} onClick={() => escolher(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="date-range">
        <div className="form-group">
          <label htmlFor="pf-inicio">De</label>
          <input id="pf-inicio" type="date" value={inicio} max={fim} onChange={(e) => onChange({ periodo: 'custom', inicio: e.target.value, fim })} />
        </div>
        <div className="form-group">
          <label htmlFor="pf-fim">Até</label>
          <input id="pf-fim" type="date" value={fim} min={inicio} onChange={(e) => onChange({ periodo: 'custom', inicio, fim: e.target.value })} />
        </div>
      </div>
    </div>
  )
}
