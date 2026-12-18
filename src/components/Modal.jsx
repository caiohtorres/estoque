import { useEffect } from 'react'
import { X } from 'lucide-react'

/** Modal acessível: fecha com Esc ou clique fora. Use `onSubmit` para virar formulário. */
export default function Modal({ title, onClose, children, footer, onSubmit, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [onClose])

  const conteudo = (
    <>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </>
  )

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}><X size={18} /></button>
        </div>
        {onSubmit ? <form onSubmit={onSubmit} noValidate>{conteudo}</form> : conteudo}
      </div>
    </div>
  )
}
