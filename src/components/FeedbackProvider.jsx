import { useCallback, useMemo, useRef, useState } from 'react'
import { CheckCircle2, AlertCircle, Info } from 'lucide-react'
import { FeedbackContext } from '../lib/feedbackContext'
import Modal from './Modal'

const ICONES = { success: CheckCircle2, error: AlertCircle, info: Info }

export default function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [dialogo, setDialogo] = useState(null)
  const [motivo, setMotivo] = useState('')
  const resolver = useRef(null)

  const toast = useCallback((mensagem, tipo = 'success') => {
    const id = Math.random().toString(36).slice(2)
    setToasts((t) => [...t, { id, mensagem, tipo }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tipo === 'error' ? 6000 : 3500)
  }, [])

  // Retorna true/false, ou o texto do motivo quando pedirMotivo = true (null se cancelar)
  const confirm = useCallback((opcoes) => {
    setMotivo('')
    setDialogo(opcoes)
    return new Promise((resolve) => { resolver.current = resolve })
  }, [])

  function fechar(resultado) {
    resolver.current?.(resultado)
    resolver.current = null
    setDialogo(null)
  }

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm])

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = ICONES[t.tipo] || Info
          return <div key={t.id} className={`toast ${t.tipo}`}><Icon size={18} /><span>{t.mensagem}</span></div>
        })}
      </div>
      {dialogo && (
        <Modal
          title={dialogo.titulo || 'Confirmar'}
          onClose={() => fechar(dialogo.pedirMotivo ? null : false)}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => fechar(dialogo.pedirMotivo ? null : false)}>Voltar</button>
              <button
                type="button"
                className={`btn ${dialogo.perigo ? 'danger' : 'primary'}`}
                disabled={dialogo.pedirMotivo && !motivo.trim()}
                onClick={() => fechar(dialogo.pedirMotivo ? motivo.trim() : true)}
              >
                {dialogo.confirmar || 'Confirmar'}
              </button>
            </>
          )}
        >
          <p className="confirm-text">{dialogo.mensagem}</p>
          {dialogo.pedirMotivo && (
            <div className="form-group" style={{ marginTop: 14 }}>
              <label htmlFor="motivo-confirm">{dialogo.rotuloMotivo || 'Motivo *'}</label>
              <input id="motivo-confirm" value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
            </div>
          )}
        </Modal>
      )}
    </FeedbackContext.Provider>
  )
}
