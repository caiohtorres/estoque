// Todas as operações que mexem em estoque, vendas, parcelas e recebimentos
// passam por funções transacionais (RPC) no banco. Nada é gravado direto pelo cliente.
import { supabase } from './supabase'

// --- Estoque, compras e vendas (funções que já existiam) ---
export const registrarVenda = (p) => supabase.rpc('registrar_venda', p)
export const cancelarVenda = (id) => supabase.rpc('cancelar_venda', { p_venda_id: id })
export const registrarCompra = (p) => supabase.rpc('registrar_compra', p)
export const atualizarStatusCompra = (id, status) =>
  supabase.rpc('atualizar_status_compra', { p_compra_id: id, p_status: status })
export const ajustarEstoque = (p) => supabase.rpc('ajustar_estoque', p)

// --- Vendas com forma de pagamento / crediário ---
export const registrarVendaCompleta = (p) => supabase.rpc('registrar_venda_completa', p)

// --- Contas a receber ---
export const registrarSaldoVendaExistente = (p) => supabase.rpc('registrar_saldo_venda_existente', p)
export const registrarRecebimento = (p) => supabase.rpc('registrar_recebimento', p)
export const estornarRecebimento = (id, motivo) =>
  supabase.rpc('estornar_recebimento', { p_recebimento_id: id, p_motivo: motivo })
export const cancelarParcelamento = (vendaId, motivo) =>
  supabase.rpc('cancelar_parcelamento', { p_venda_id: vendaId, p_motivo: motivo })

// --- Leitura agregada (calculada no banco) ---
export const resumoFinanceiro = (inicio, fim) =>
  supabase.rpc('resumo_financeiro', { p_inicio: inicio, p_fim: fim })
