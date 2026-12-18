import { useContext } from 'react'
import { FeedbackContext } from '../lib/feedbackContext'

/** toast(mensagem, tipo?) e confirm({ titulo, mensagem, confirmar, perigo, pedirMotivo }) */
export function useFeedback() {
  const ctx = useContext(FeedbackContext)
  if (!ctx) throw new Error('useFeedback precisa estar dentro de <FeedbackProvider>')
  return ctx
}
