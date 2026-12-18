import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { supabase } from './lib/supabase'
import Login from './pages/Login'
import Layout from './components/Layout'
import FeedbackProvider from './components/FeedbackProvider'
import { Loading } from './components/States'

// Cada página é carregada sob demanda (deixa a abertura do sistema mais rápida)
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Produtos = lazy(() => import('./pages/Produtos'))
const Compras = lazy(() => import('./pages/Compras'))
const Vendas = lazy(() => import('./pages/Vendas'))
const ContasReceber = lazy(() => import('./pages/ContasReceber'))
const Estoque = lazy(() => import('./pages/Estoque'))
const Relatorios = lazy(() => import('./pages/Relatorios'))
const Metas = lazy(() => import('./pages/Metas'))

function ProtectedRoutes() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  if (loading) return <div className="loading-screen">Carregando...</div>
  if (!session) return <Navigate to="/login" replace />

  return (
    <Layout>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/produtos" element={<Produtos />} />
          <Route path="/compras" element={<Compras />} />
          <Route path="/vendas" element={<Vendas />} />
          <Route path="/receber" element={<ContasReceber />} />
          <Route path="/estoque" element={<Estoque />} />
          <Route path="/relatorios" element={<Relatorios />} />
          <Route path="/metas" element={<Metas />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}

export default function App() {
  return (
    <FeedbackProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
      </BrowserRouter>
    </FeedbackProvider>
  )
}
