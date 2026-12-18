-- =============================================================================
-- Bateria de testes do banco — roda SOMENTE na réplica local, nunca em produção.
-- Usa um usuário de teste isolado (com produtos próprios) e verifica também
-- que nada do usuário real é visível ou alterado.
-- =============================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create schema if not exists teste;
create table if not exists teste.resultados(n serial, nome text, ok boolean, detalhe text);
truncate teste.resultados;

create or replace function teste.ok(p_nome text, p_cond boolean, p_detalhe text default null) returns void
language plpgsql as $$ begin
  insert into teste.resultados(nome, ok, detalhe) values (p_nome, coalesce(p_cond, false), p_detalhe);
end $$;

-- espera erro contendo um trecho
create or replace function teste.erro(p_nome text, p_sql text, p_trecho text) returns void
language plpgsql as $$
declare msg text;
begin
  begin
    execute p_sql;
    insert into teste.resultados(nome, ok, detalhe) values (p_nome, false, 'deveria ter dado erro');
  exception when others then
    msg := sqlerrm;
    insert into teste.resultados(nome, ok, detalhe) values (p_nome, position(lower(p_trecho) in lower(msg)) > 0, msg);
  end;
end $$;
grant usage on schema teste to authenticated;
grant all on all tables in schema teste to authenticated;
grant all on all sequences in schema teste to authenticated;
grant execute on all functions in schema teste to authenticated;

-- usuário de teste
insert into auth.users(id, email) values ('11111111-1111-1111-1111-111111111111', 'teste@local') on conflict do nothing;

-- snapshot do usuário real antes dos testes
create temp table antes as
select (select count(*) from public.produtos) produtos, (select count(*) from public.vendas) vendas,
       (select count(*) from public.compras) compras, (select count(*) from public.movimentacoes_estoque) movs,
       (select sum(total) from public.vendas where status <> 'Cancelada') fat,
       (select sum(lucro) from public.vendas where status <> 'Cancelada') lucro,
       (select sum(estoque_atual) from public.produtos) estoque;
grant select on antes to authenticated;

-- ===================== a partir daqui, como usuário de teste =================
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false);

-- Isolamento (RLS)
select teste.ok('RLS: usuário de teste não vê produtos do dono', (select count(*) from public.produtos) = 0);
select teste.ok('RLS: usuário de teste não vê vendas do dono', (select count(*) from public.vendas) = 0);
select teste.ok('RLS: usuário de teste não vê parcelas de ninguém', (select count(*) from public.vw_parcelas) = 0);

-- Produto e estoque inicial
insert into public.produtos(nome, preco_custo, preco_venda, estoque_minimo, categoria)
values ('TESTE Celular', 0, 1000, 2, 'Teste'), ('TESTE Capinha', 0, 50, 1, 'Teste');
select teste.erro('Produto não pode nascer com estoque', $q$insert into public.produtos(nome, estoque_atual) values ('x', 5)$q$, 'row-level security');
select teste.erro('Estoque não muda por UPDATE direto',
  $q$update public.produtos set estoque_atual = 99 where nome = 'TESTE Celular'$q$, 'só podem ser alterados');

-- Compra recebida: entra no estoque e define custo médio
select public.registrar_compra('Fornecedor T', (select id from public.produtos where nome='TESTE Celular'), 10, 600, current_date, null, 'Recebido');
select public.registrar_compra('Fornecedor T', (select id from public.produtos where nome='TESTE Celular'), 10, 700, current_date, null, 'Recebido');
select teste.ok('Compra: estoque = 20', (select estoque_atual from public.produtos where nome='TESTE Celular') = 20);
select teste.ok('Compra: custo médio = 650,00', (select preco_custo from public.produtos where nome='TESTE Celular') = 650.00);
select teste.ok('Compra: custo total do estoque = 13.000,00', (select custo_estoque_total from public.produtos where nome='TESTE Celular') = 13000.00);

-- Compra em rota não altera estoque; depois recebida altera
select public.registrar_compra('Fornecedor T', (select id from public.produtos where nome='TESTE Capinha'), 5, 10, current_date, '10 dias', 'Em rota');
select teste.ok('Compra em rota não altera estoque', (select estoque_atual from public.produtos where nome='TESTE Capinha') = 0);
select public.atualizar_status_compra((select c.id from public.compras c join public.compra_itens i on i.compra_id=c.id join public.produtos p on p.id=i.produto_id where p.nome='TESTE Capinha'), 'Recebido');
select teste.ok('Compra marcada como recebida entra no estoque', (select estoque_atual from public.produtos where nome='TESTE Capinha') = 5);

-- CORREÇÃO: cancelar compra recebida (antes sempre dava erro)
select public.atualizar_status_compra((select c.id from public.compras c join public.compra_itens i on i.compra_id=c.id join public.produtos p on p.id=i.produto_id where p.nome='TESTE Capinha'), 'Cancelada');
select teste.ok('Correção: cancelar compra recebida funciona e devolve estoque', (select estoque_atual from public.produtos where nome='TESTE Capinha') = 0);
select teste.ok('Correção: estorno de compra gera movimentação com data',
  (select count(*) from public.movimentacoes_estoque where motivo='Estorno de compra' and data is not null) = 1);

-- ================= EXEMPLO OBRIGATÓRIO: R$ 1.000,00 em 5x ====================
create temp table ctx(venda uuid, venda2 uuid, venda3 uuid);
grant all on ctx to authenticated;
insert into ctx(venda) select public.registrar_venda_completa(
  'Maria Teste', (select id from public.produtos where nome='TESTE Celular'), 1, 1000, current_date, 'Pago', 'Crediário',
  null, 5, current_date + 30, null, 0);

select teste.ok('1000/5x: existe UMA venda', (select count(*) from public.vendas) = 1);
select teste.ok('1000/5x: venda de R$ 1.000,00', (select total from public.vendas) = 1000.00);
select teste.ok('1000/5x: lucro calculado uma vez (1000 - 650 = 350)', (select lucro from public.vendas) = 350.00);
select teste.ok('1000/5x: cinco parcelas', (select count(*) from public.parcelas) = 5);
select teste.ok('1000/5x: cada parcela R$ 200,00', (select bool_and(valor = 200.00) from public.parcelas));
select teste.ok('1000/5x: vencimentos mensais',
  (select array_agg(vencimento order by numero) from public.parcelas) =
  (select array_agg((current_date + 30 + make_interval(months => g))::date order by g) from generate_series(0,4) g));
select teste.ok('1000/5x: estoque baixou 1 unidade só', (select estoque_atual from public.produtos where nome='TESTE Celular') = 19);
select teste.ok('1000/5x: cliente cadastrado automaticamente', (select count(*) from public.clientes where nome='Maria Teste') = 1);
select teste.ok('1000/5x: saldo devedor = 1000', (select saldo_devedor from public.vw_vendas_financeiro) = 1000.00);
select teste.ok('1000/5x: valor recebido = 0', (select valor_recebido from public.vw_vendas_financeiro) = 0);

-- recebimentos
create temp table snap as select (select count(*) from public.vendas) v, (select sum(total) from public.vendas) fat,
  (select sum(lucro) from public.vendas) lucro, (select estoque_atual from public.produtos where nome='TESTE Celular') est,
  (select count(*) from public.movimentacoes_estoque) movs;
grant select on snap to authenticated;

select public.registrar_recebimento((select venda from ctx), 200, current_date, 'Pix', 'parcela 1', null);
select teste.ok('Recebimento: parcela 1 paga', (select situacao from public.vw_parcelas where numero=1) = 'Paga');
select teste.ok('Recebimento: saldo 800', (select saldo_devedor from public.vw_vendas_financeiro) = 800.00);

-- parcial: 50 na parcela 2
select public.registrar_recebimento((select venda from ctx), 50, current_date, 'Dinheiro', null, null);
select teste.ok('Parcial: parcela 2 parcialmente paga', (select situacao from public.vw_parcelas where numero=2) = 'Parcialmente paga');
select teste.ok('Parcial: saldo da parcela 2 = 150', (select saldo from public.vw_parcelas where numero=2) = 150.00);
-- mesma parcela paga em mais de uma vez
select public.registrar_recebimento((select venda from ctx), 150, current_date, 'Pix', null, (select id from public.parcelas where numero=2));
select teste.ok('Parcela paga em duas vezes fica Paga', (select situacao from public.vw_parcelas where numero=2) = 'Paga');
select teste.ok('Parcela 2 tem 2 recebimentos', (select count(*) from public.recebimentos r join public.parcelas p on p.id=r.parcela_id where p.numero=2) = 2);

-- pagamento que cobre mais de uma parcela (250 = parcela 3 inteira + 50 da 4)
select public.registrar_recebimento((select venda from ctx), 250, current_date, 'Transferência', null, null);
select teste.ok('Pagamento distribuído: parcela 3 paga', (select situacao from public.vw_parcelas where numero=3) = 'Paga');
select teste.ok('Pagamento distribuído: parcela 4 com 50', (select valor_pago from public.vw_parcelas where numero=4) = 50.00);
select teste.ok('Pagamento distribuído: 1 lote, 2 registros',
  (select count(*) from public.recebimentos where forma_pagamento='Transferência') = 2
  and (select count(distinct lote_id) from public.recebimentos where forma_pagamento='Transferência') = 1);

-- antecipação: pagar a parcela 5 (a última) antes da 4
select public.registrar_recebimento((select venda from ctx), 200, current_date, 'Pix', 'antecipação', (select id from public.parcelas where numero=5));
select teste.ok('Antecipação: parcela 5 paga antes da 4', (select situacao from public.vw_parcelas where numero=5) = 'Paga'
  and (select situacao from public.vw_parcelas where numero=4) = 'Parcialmente paga');

-- não aceita mais que o saldo
select teste.erro('Bloqueia recebimento acima do saldo',
  format('select public.registrar_recebimento(%L, 151, current_date, %L)', (select venda from ctx), 'Pix'), 'maior que o saldo');
select teste.erro('Bloqueia valor acima do saldo da parcela escolhida',
  format('select public.registrar_recebimento(%L, 151, current_date, %L, null, %L)', (select venda from ctx), 'Pix', (select id from public.parcelas where numero=4)), 'maior que o saldo');
select teste.erro('Bloqueia valor zero', format('select public.registrar_recebimento(%L, 0, current_date, %L)', (select venda from ctx), 'Pix'), 'maior que zero');
select teste.erro('Bloqueia data futura', format('select public.registrar_recebimento(%L, 10, current_date + 5, %L)', (select venda from ctx), 'Pix'), 'futura');
select teste.erro('Bloqueia forma "Crediário" num recebimento', format('select public.registrar_recebimento(%L, 10, current_date, %L)', (select venda from ctx), 'Crediário'), 'forma de pagamento');

-- quitação
select public.registrar_recebimento((select venda from ctx), 150, current_date, 'Dinheiro', 'quitação', null);
select teste.ok('Quitação: saldo zero', (select saldo_devedor from public.vw_vendas_financeiro) = 0);
select teste.ok('Quitação: valor recebido = 1000', (select valor_recebido from public.vw_vendas_financeiro) = 1000.00);
select teste.ok('Quitação: todas as parcelas pagas', (select bool_and(situacao='Paga') from public.vw_parcelas));
select teste.erro('Quitação: não aceita novo recebimento', format('select public.registrar_recebimento(%L, 1, current_date, %L)', (select venda from ctx), 'Pix'), 'não tem saldo');

-- REGRA FUNDAMENTAL: recebimentos não criam venda, faturamento, lucro nem baixa de estoque
select teste.ok('Recebimentos NÃO criaram vendas', (select count(*) from public.vendas) = (select v from snap));
select teste.ok('Recebimentos NÃO alteraram faturamento', (select sum(total) from public.vendas) = (select fat from snap));
select teste.ok('Recebimentos NÃO alteraram lucro', (select sum(lucro) from public.vendas) = (select lucro from snap));
select teste.ok('Recebimentos NÃO baixaram estoque', (select estoque_atual from public.produtos where nome='TESTE Celular') = (select est from snap));
select teste.ok('Recebimentos NÃO geraram movimentação de estoque', (select count(*) from public.movimentacoes_estoque) = (select movs from snap));
select teste.ok('Soma dos recebimentos = 1000', (select sum(valor) from public.recebimentos where not estornado) = 1000.00);

-- estorno de recebimento: preserva histórico, reabre saldo
select public.estornar_recebimento((select id from public.recebimentos where observacao='quitação'), 'Pix voltou');
select teste.ok('Estorno: registro preservado e marcado', (select estornado from public.recebimentos where observacao='quitação'));
select teste.ok('Estorno: saldo volta a 150', (select saldo_devedor from public.vw_vendas_financeiro) = 150.00);
select teste.erro('Estorno exige motivo', format('select public.estornar_recebimento(%L, %L)', (select id from public.recebimentos where observacao='parcela 1'), ' '), 'motivo');
select teste.erro('Não estorna duas vezes', format('select public.estornar_recebimento(%L, %L)', (select id from public.recebimentos where observacao='quitação'), 'x'), 'já foi estornado');
select teste.erro('Cancelar venda com recebimentos exige estorno antes',
  format('select public.cancelar_venda(%L)', (select venda from ctx)), 'estorne os recebimentos');

-- ============ Centavos: R$ 100,00 em 3x = 33,33 + 33,33 + 33,34 ==============
update ctx set venda2 = public.registrar_venda_completa(
  'João Teste', (select id from public.produtos where nome='TESTE Celular'), 1, 100, current_date, 'Pago', 'Crediário',
  null, 3, current_date - 60, null, 0);
select teste.ok('Centavos: 33,33 / 33,33 / 33,34',
  (select array_agg(valor order by numero) from public.parcelas where venda_id = (select venda2 from ctx)) = array[33.33, 33.33, 33.34]::numeric[]);
select teste.ok('Centavos: soma exata 100,00', (select sum(valor) from public.parcelas where venda_id = (select venda2 from ctx)) = 100.00);

-- Atraso: vencimentos em -60 e -30 dias estão vencidos
select teste.ok('Atraso: 2 parcelas vencidas', (select count(*) from public.vw_parcelas where venda_id=(select venda2 from ctx) and situacao='Vencida') = 2);
select teste.ok('Atraso: dias de atraso da 1ª = 60', (select dias_atraso from public.vw_parcelas where venda_id=(select venda2 from ctx) and numero=1) = public.hoje_br() - (current_date - 60));
select teste.ok('Atraso: saldo vencido da venda = 66,66', (select saldo_vencido from public.vw_vendas_financeiro where id=(select venda2 from ctx)) = 66.66);
select public.registrar_recebimento((select venda2 from ctx), 10, current_date, 'Pix');
select teste.ok('Vencida e paga em parte continua Vencida, marcada como parcial',
  (select situacao = 'Vencida' and parcialmente_paga from public.vw_parcelas where venda_id=(select venda2 from ctx) and numero=1));

-- Entrada + datas personalizadas
update ctx set venda3 = public.registrar_venda_completa(
  'Maria Teste', (select id from public.produtos where nome='TESTE Celular'), 2, 500, current_date, 'Pago', 'Crediário',
  null, 2, null, array[current_date + 10, current_date + 45]::date[], 200);
select teste.ok('Entrada: parcelas somam total - entrada (800)', (select sum(valor) from public.parcelas where venda_id=(select venda3 from ctx)) = 800.00);
select teste.ok('Entrada: valor recebido = 200 (a entrada)', (select valor_recebido from public.vw_vendas_financeiro where id=(select venda3 from ctx)) = 200.00);
select teste.ok('Datas personalizadas respeitadas', (select array_agg(vencimento order by numero) from public.parcelas where venda_id=(select venda3 from ctx)) = array[current_date + 10, current_date + 45]::date[]);
select teste.ok('Cliente reaproveitado pelo nome (sem duplicar)', (select count(*) from public.clientes where lower(nome)='maria teste') = 1);
select teste.ok('Saldo por cliente: Maria deve 150 + 800', (select saldo_devedor from public.vw_clientes_saldo where cliente_nome='Maria Teste') = 950.00);

-- Validações de venda
select teste.erro('Crediário exige parcelas', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Crediário')$q$, 'parcelas inválida');
select teste.erro('Entrada não pode ser >= total', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Crediário', null, 2, current_date, null, 10)$q$, 'entrada');
select teste.erro('Datas: quantidade diferente das parcelas', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Crediário', null, 3, null, array[current_date]::date[])$q$, 'exatamente 3');
select teste.erro('À vista não aceita parcelas', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Pix', null, 2, current_date)$q$, 'só se aplicam');
select teste.erro('Forma de pagamento inválida', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Cheque')$q$, 'forma de pagamento');
select teste.erro('Estoque negativo bloqueado', $q$select public.registrar_venda_completa('X', (select id from public.produtos where nome='TESTE Capinha'), 1, 10, current_date, 'Pago', 'Pix')$q$, 'estoque insuficiente');
select teste.erro('Crediário sem nome de cliente', $q$select public.registrar_venda_completa(' ', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Crediário', null, 1, current_date)$q$, 'informe o cliente');

-- Venda à vista com forma de pagamento: sem parcelas, recebida integralmente
select public.registrar_venda_completa('Avulso', (select id from public.produtos where nome='TESTE Celular'), 1, 900, current_date, 'Pago', 'Cartão de crédito');
select teste.ok('À vista: sem parcelas, recebido = total, saldo 0',
  (select qtd_parcelas = 0 and valor_recebido = 900 and saldo_devedor = 0 from public.vw_vendas_financeiro where total = 900));
select teste.ok('À vista: forma de pagamento gravada', (select forma_pagamento from public.vendas where total = 900) = 'Cartão de crédito');

-- Venda "antiga" (criada pelo fluxo anterior) recebendo saldo em aberto
select public.registrar_venda('Cliente Antigo', (select id from public.produtos where nome='TESTE Celular'), 1, 600, current_date - 40, 'Pago');
create temp table antiga as select * from public.vendas where cliente = 'Cliente Antigo';
grant select on antiga to authenticated;
select public.registrar_saldo_venda_existente((select id from antiga), 400, 2, current_date - 10, null, null);
select teste.ok('Venda antiga: linha da venda NÃO foi alterada',
  (select row(v.id, v.cliente, v.data, v.status, v.total, v.custo_total, v.lucro, v.created_at, v.forma_pagamento, v.cliente_id)::text from public.vendas v where v.id = (select id from antiga))
  = (select row(a.id, a.cliente, a.data, a.status, a.total, a.custo_total, a.lucro, a.created_at, a.forma_pagamento, a.cliente_id)::text from antiga a));
select teste.ok('Venda antiga: 2 parcelas de 200 com origem saldo_anterior',
  (select count(*) from public.parcelas where venda_id=(select id from antiga) and valor=200 and origem='saldo_anterior') = 2);
select teste.ok('Venda antiga: recebido antes = 200, saldo = 400',
  (select valor_recebido = 200 and saldo_devedor = 400 from public.vw_vendas_financeiro where id=(select id from antiga)));
select teste.erro('Venda antiga: saldo maior que o total é bloqueado',
  format('select public.registrar_saldo_venda_existente(%L, 601, 1, current_date)', (select id from antiga)), 'no máximo');
select teste.erro('Não permite parcelar duas vezes a mesma venda',
  format('select public.registrar_saldo_venda_existente(%L, 100, 1, current_date)', (select id from antiga)), 'já possui parcelas');

-- cancelar parcelamento (correção de lançamento)
select public.cancelar_parcelamento((select id from antiga), 'lançado errado');
select teste.ok('Cancelar parcelamento: parcelas preservadas como canceladas',
  (select count(*) from public.parcelas where venda_id=(select id from antiga) and cancelada) = 2
  and (select saldo_devedor from public.vw_vendas_financeiro where id=(select id from antiga)) = 0);
select public.registrar_saldo_venda_existente((select id from antiga), 400, 2, current_date - 10, null, null);
select teste.ok('Depois de cancelado, pode registrar de novo', (select count(*) from public.parcelas where venda_id=(select id from antiga) and not cancelada) = 2);

-- Cancelar venda parcelada sem recebimentos: devolve estoque e cancela parcelas
select public.estornar_recebimento((select id from public.recebimentos where venda_id=(select venda2 from ctx) limit 1), 'teste');
create temp table est_antes as select estoque_atual from public.produtos where nome='TESTE Celular';
grant select on est_antes to authenticated;
select public.cancelar_venda((select venda2 from ctx));
select teste.ok('Cancelar venda parcelada: estoque devolvido', (select estoque_atual from public.produtos where nome='TESTE Celular') = (select estoque_atual + 1 from est_antes));
select teste.ok('Cancelar venda parcelada: parcelas canceladas, preservadas', (select bool_and(cancelada) and count(*) = 3 from public.parcelas where venda_id=(select venda2 from ctx)));
select teste.ok('Cancelar venda parcelada: some do contas a receber', (select saldo_devedor from public.vw_vendas_financeiro where id=(select venda2 from ctx)) = 0);
select teste.erro('Venda cancelada não aceita recebimento', format('select public.registrar_recebimento(%L, 1, current_date, %L)', (select venda2 from ctx), 'Pix'), 'cancelada');

-- CORREÇÃO: cancelar venda de produto desativado
select public.registrar_venda_completa('Y', (select id from public.produtos where nome='TESTE Celular'), 1, 800, current_date, 'Pago', 'Pix');
update public.produtos set ativo = false where nome = 'TESTE Celular';
select public.cancelar_venda((select id from public.vendas where total = 800 and cliente = 'Y'));
select teste.ok('Correção: cancelar venda de produto desativado funciona', (select status from public.vendas where total = 800 and cliente='Y') = 'Cancelada');
select teste.erro('Produto desativado não pode ser vendido', $q$select public.registrar_venda_completa('Z', (select id from public.produtos where nome='TESTE Celular'), 1, 10, current_date, 'Pago', 'Pix')$q$, 'inativo');
update public.produtos set ativo = true where nome = 'TESTE Celular';

-- Escrita direta bloqueada
select teste.erro('Cliente não grava parcela direto', format('insert into public.parcelas(venda_id, numero, total_parcelas, valor, vencimento) values (%L, 9, 9, 1, current_date)', (select venda from ctx)), 'permission denied');
select teste.erro('Cliente não grava recebimento direto', format('insert into public.recebimentos(lote_id, parcela_id, venda_id, valor, data, forma_pagamento) values (gen_random_uuid(), (select id from public.parcelas limit 1), %L, 1, current_date, %L)', (select venda from ctx), 'Pix'), 'permission denied');
select teste.erro('Cliente não altera recebimento direto', $q$update public.recebimentos set valor = 1$q$, 'permission denied');
select teste.erro('Cliente não apaga recebimento', $q$delete from public.recebimentos$q$, 'permission denied');
select teste.erro('Cliente não apaga clientes', $q$delete from public.clientes$q$, 'permission denied');
select teste.erro('Funções internas não executáveis', format('select public.gerar_parcelas(%L, null, 10, 1, current_date, null, %L)', (select venda from ctx), 'venda'), 'permission denied');

-- Resumo financeiro (contas do usuário de teste)
create temp table r as select public.resumo_financeiro(current_date - 90, current_date) j;
grant select on r to authenticated;
select teste.ok('Resumo: faturamento = soma das vendas não canceladas no período',
  ((select j->'vendas'->>'faturamento' from r)::numeric) = (select sum(total) from public.vendas where status<>'Cancelada' and data between current_date-90 and current_date));
select teste.ok('Resumo: lucro = soma dos lucros',
  ((select j->'vendas'->>'lucro' from r)::numeric) = (select sum(lucro) from public.vendas where status<>'Cancelada' and data between current_date-90 and current_date));
select teste.ok('Resumo: em aberto = soma dos saldos das parcelas',
  ((select j->'contas_a_receber'->>'em_aberto' from r)::numeric) = (select sum(saldo) from public.vw_parcelas where not cancelada and status_venda<>'Cancelada'));
select teste.ok('Resumo: recebido = à vista/entradas + parcelas recebidas',
  ((select j->'recebimentos'->>'total' from r)::numeric) =
  (select sum(valor_recebido) from public.vw_vendas_financeiro where status<>'Cancelada' and data between current_date-90 and current_date)
   - coalesce((select sum(x.valor) from public.recebimentos x join public.vendas v on v.id=x.venda_id where not x.estornado and v.status<>'Cancelada' and v.data between current_date-90 and current_date and x.data not between current_date-90 and current_date),0));
select teste.ok('Resumo: faturamento = recebido + a receber (vendas do período, sem recebimentos fora dele)',
  ((select j->'vendas'->>'faturamento' from r)::numeric) =
  (select sum(valor_recebido + saldo_devedor) from public.vw_vendas_financeiro where status<>'Cancelada' and data between current_date-90 and current_date));
select teste.ok('Resumo: por_dia vai da 1ª venda do período até o fim',
  jsonb_array_length((select j->'por_dia' from r)) = (current_date - (select min(data) from public.vendas where status<>'Cancelada' and data >= current_date-90)) + 1);
select teste.ok('Resumo: soma do por_dia = faturamento',
  (select sum((d->>'faturamento')::numeric) from r, jsonb_array_elements(j->'por_dia') d) = ((select j->'vendas'->>'faturamento' from r)::numeric));

reset role;
select set_config('request.jwt.claims', '', false);

-- ===================== Dados do usuário real intactos ========================
select teste.ok('Dono: nº de produtos igual', (select count(*) from public.produtos where user_id <> '11111111-1111-1111-1111-111111111111') = (select produtos from antes));
select teste.ok('Dono: nº de vendas igual', (select count(*) from public.vendas where user_id <> '11111111-1111-1111-1111-111111111111') = (select vendas from antes));
select teste.ok('Dono: nº de compras igual', (select count(*) from public.compras where user_id <> '11111111-1111-1111-1111-111111111111') = (select compras from antes));
select teste.ok('Dono: nº de movimentações igual', (select count(*) from public.movimentacoes_estoque where user_id <> '11111111-1111-1111-1111-111111111111') = (select movs from antes));
select teste.ok('Dono: faturamento igual', (select sum(total) from public.vendas where status <> 'Cancelada' and user_id <> '11111111-1111-1111-1111-111111111111') = (select fat from antes));
select teste.ok('Dono: lucro igual', (select sum(lucro) from public.vendas where status <> 'Cancelada' and user_id <> '11111111-1111-1111-1111-111111111111') = (select lucro from antes));
select teste.ok('Dono: estoque igual', (select sum(estoque_atual) from public.produtos where user_id <> '11111111-1111-1111-1111-111111111111') = (select estoque from antes));

select n, case when ok then 'OK   ' else 'FALHA' end as resultado, nome, case when not ok then detalhe end as detalhe
from teste.resultados order by n;
select count(*) filter (where ok) as passou, count(*) filter (where not ok) as falhou from teste.resultados;
