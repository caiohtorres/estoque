-- =============================================================================
-- VERIFICAÇÃO DE INTEGRIDADE — somente leitura (só SELECT). Pode rodar em produção.
-- Rode ANTES e DEPOIS da migration: todas as linhas do resultado devem ser idênticas.
-- A assinatura usa só as colunas que existiam antes (as novas colunas opcionais de
-- vendas ficam de fora), então qualquer alteração em um registro antigo muda o valor.
-- =============================================================================
set timezone = 'UTC';
  select 'produtos' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.user_id, t.nome, t.sku, t.categoria, t.preco_custo, t.preco_venda, t.estoque_atual, t.estoque_minimo, t.custo_estoque_total, t.ativo, t.created_at, t.updated_at)::text, '|' order by t.id), '')) as assinatura from public.produtos t union all
  select 'compras' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.user_id, t.fornecedor, t.data, t.prazo, t.status, t.total, t.recebida_em, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.compras t union all
  select 'compra_itens' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.compra_id, t.produto_id, t.quantidade, t.custo_unitario, t.total, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.compra_itens t union all
  select 'vendas' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.user_id, t.cliente, t.data, t.status, t.total, t.custo_total, t.lucro, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.vendas t union all
  select 'venda_itens' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.venda_id, t.produto_id, t.quantidade, t.preco_unitario, t.custo_unitario, t.total, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.venda_itens t union all
  select 'movimentacoes_estoque' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.user_id, t.produto_id, t.tipo, t.quantidade, t.estoque_anterior, t.estoque_novo, t.motivo, t.referencia_tipo, t.referencia_id, t.data, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.movimentacoes_estoque t union all
  select 'metas' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.user_id, t.label, t.target, t.unit, t.tipo, t.data_inicio, t.data_fim, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.metas t union all
  select 'categories' as tabela, count(*) as linhas, md5(coalesce(string_agg(row(t.id, t.name, t.created_at)::text, '|' order by t.id), '')) as assinatura from public.categories t
union all
  select 'TOTAIS', null, json_build_object(
    'faturamento', (select sum(total) from public.vendas where status <> 'Cancelada'),
    'lucro', (select sum(lucro) from public.vendas where status <> 'Cancelada'),
    'custo_vendas', (select sum(custo_total) from public.vendas where status <> 'Cancelada'),
    'unidades_estoque', (select sum(estoque_atual) from public.produtos),
    'custo_estoque', (select sum(custo_estoque_total) from public.produtos),
    'compras_recebidas', (select sum(total) from public.compras where status = 'Recebido'),
    'soma_movimentacoes', (select sum(quantidade) from public.movimentacoes_estoque)
  )::text
order by 1;
