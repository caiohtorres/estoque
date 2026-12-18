/** Situação do produto no estoque (usada na tela Estoque e no detalhe). */
export function situacaoEstoque(p) {
  if (p.estoque_atual <= 0) return { id: 'sem', tone: 'danger', texto: 'Sem estoque' }
  if (p.estoque_atual <= p.estoque_minimo) return { id: 'baixo', tone: 'warn', texto: 'Estoque baixo' }
  return { id: 'ok', tone: 'ok', texto: 'Disponível' }
}

