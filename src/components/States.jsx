import { AlertCircle, Loader2 } from 'lucide-react'

export function ErrorAlert({ children }) {
  if (!children) return null
  return <div className="alert error" role="alert"><AlertCircle size={16} /><span>{children}</span></div>
}

export function Loading({ texto = 'Carregando...' }) {
  return <div className="empty-state"><Loader2 size={26} className="spin" /><p>{texto}</p></div>
}

export function Empty({ icon: Icon, texto, children }) {
  return (
    <div className="empty-state">
      {Icon && <Icon size={30} />}
      <p>{texto}</p>
      {children}
    </div>
  )
}

export function Badge({ tone = 'info', children }) {
  return <span className={`badge ${tone}`}>{children}</span>
}
