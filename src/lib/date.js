// Datas sempre no formato "AAAA-MM-DD", no fuso local do navegador.

export function toDateInput(date) {
  const d = new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayInput() {
  return toDateInput(new Date())
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return toDateInput(d)
}

/** Soma meses mantendo o dia; se o mês não tiver o dia, usa o último dia (igual ao banco). */
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const alvo = new Date(y, m - 1 + months, 1)
  const ultimo = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate()
  alvo.setDate(Math.min(d, ultimo))
  return toDateInput(alvo)
}

export function startOfWeek(iso) {
  const d = new Date(`${iso}T00:00:00`)
  const day = d.getDay()
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day))
  return toDateInput(d)
}

export const PERIODOS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'mes', label: 'Este mês' },
  { id: '30dias', label: 'Últimos 30 dias' },
  { id: 'mes_passado', label: 'Mês passado' },
  { id: 'ano', label: 'Este ano' },
  { id: 'tudo', label: 'Desde o início' },
]

export function getPeriodRange(period) {
  const today = todayInput()
  const [y, m] = today.split('-').map(Number)
  switch (period) {
    case 'hoje': return { start: today, end: today }
    case 'semana': return { start: startOfWeek(today), end: today }
    case 'mes': return { start: toDateInput(new Date(y, m - 1, 1)), end: today }
    case '30dias': return { start: addDays(today, -29), end: today }
    case 'mes_passado': return { start: toDateInput(new Date(y, m - 2, 1)), end: toDateInput(new Date(y, m - 1, 0)) }
    case 'ano': return { start: `${y}-01-01`, end: today }
    case 'tudo': return { start: '2000-01-01', end: today }
    default: return { start: today, end: today }
  }
}
