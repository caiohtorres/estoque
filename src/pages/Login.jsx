import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Package, AlertCircle } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'

// Cadastro público removido: só a conta do dono entra no sistema.
// (O cadastro também deve ficar desativado no Supabase: Authentication > Sign In / Providers > "Allow new users to sign up".)
export default function Login() {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [hasSession, setHasSession] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setHasSession(Boolean(data.session))
      setChecking(false)
    })
  }, [])

  if (checking) return <div className="loading-screen">Carregando...</div>
  if (hasSession) return <Navigate to="/" replace />

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error: err } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (!err) return navigate('/', { replace: true })
    const m = err.message || ''
    if (m.includes('Email not confirmed')) setError('Confirme seu e-mail antes de entrar (veja sua caixa de entrada).')
    else if (m.includes('Failed to fetch')) setError('Não foi possível conectar ao servidor. Verifique sua internet.')
    else setError('E-mail ou senha incorretos.')
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo"><Package size={28} /></div>
        <h1>Meu Estoque</h1>
        <p className="login-subtitle">Entre para acessar seu painel</p>
        {!isSupabaseConfigured && (
          <div className="alert error"><AlertCircle size={16} /> Supabase não configurado. Copie .env.example para .env e preencha a URL e a chave.</div>
        )}
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-email">E-mail</label>
            <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu@email.com" required autoComplete="email" />
          </div>
          <div className="form-group">
            <label htmlFor="login-senha">Senha</label>
            <input id="login-senha" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Sua senha" required autoComplete="current-password" />
          </div>
          {error && <div className="alert error"><AlertCircle size={16} /> {error}</div>}
          <button type="submit" className="btn primary block" disabled={loading}>{loading ? 'Entrando...' : 'Entrar'}</button>
        </form>
      </div>
    </div>
  )
}
