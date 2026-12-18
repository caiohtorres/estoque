-- =============================================================================
-- Migration 20261218_01 — Contas a receber, formas de pagamento e correções
-- =============================================================================
-- Totalmente ADITIVA:
--   * NÃO apaga, NÃO altera e NÃO recalcula nenhum registro existente.
--   * Cria 3 tabelas novas (clientes, parcelas, recebimentos), 2 colunas OPCIONAIS
--     em vendas (forma_pagamento, cliente_id — ficam vazias nas vendas antigas),
--     views e funções novas.
--   * Substitui (create or replace) 3 funções existentes só para corrigir bugs:
--       - cancelar_venda: passa a funcionar com produto desativado e trata parcelas.
--       - atualizar_status_compra: o cancelamento de compra recebida dava erro
--         (INSERT com 10 valores para 9 colunas).
--       - protect_product_stock: a trava de estoque/custo podia ser contornada.
--     A lógica de estoque/custo dessas funções foi mantida idêntica.
--   * Executa tudo numa transação: se qualquer comando falhar, nada é aplicado.
--
-- Regra financeira:
--   Venda      = operação comercial. Define faturamento, custo e lucro (uma vez só).
--   Parcela    = obrigação de pagamento ligada a UMA venda. Não gera faturamento.
--   Recebimento= entrada de dinheiro numa parcela. Não gera venda, faturamento,
--                lucro nem baixa de estoque. Estorno preserva o registro.
--   Valor recebido de uma venda = total - soma das parcelas + recebimentos válidos.
--   (Venda sem parcelas = recebida integralmente na data da venda, como hoje.)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Utilitário: data de hoje no fuso do Brasil (o servidor do Supabase usa UTC)
-- -----------------------------------------------------------------------------
create or replace function public.hoje_br() returns date
language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- -----------------------------------------------------------------------------
-- Formas de pagamento aceitas
-- -----------------------------------------------------------------------------
create or replace function public.forma_pagamento_valida(p text, p_permite_crediario boolean default true)
returns boolean language sql immutable set search_path = public as $$
  select p in ('Dinheiro','Pix','Cartão de débito','Cartão de crédito','Transferência','Boleto','Outro')
      or (p_permite_crediario and p = 'Crediário')
$$;

-- -----------------------------------------------------------------------------
-- Clientes
-- -----------------------------------------------------------------------------
create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  nome text not null check (length(trim(nome)) > 0),
  telefone text,
  observacoes text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists clientes_user_nome_unique on public.clientes (user_id, lower(trim(nome)));
create index if not exists clientes_user_idx on public.clientes (user_id);

drop trigger if exists clientes_touch_updated_at on public.clientes;
create trigger clientes_touch_updated_at before update on public.clientes
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Colunas opcionais em vendas (vendas antigas ficam com NULL = "não informado")
-- -----------------------------------------------------------------------------
alter table public.vendas add column if not exists forma_pagamento text;
alter table public.vendas add column if not exists cliente_id uuid references public.clientes(id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'vendas_forma_pagamento_check') then
    alter table public.vendas add constraint vendas_forma_pagamento_check
      check (forma_pagamento is null or public.forma_pagamento_valida(forma_pagamento, true));
  end if;
end $$;
create index if not exists vendas_cliente_idx on public.vendas (cliente_id);

-- -----------------------------------------------------------------------------
-- Parcelas (obrigações de pagamento de uma venda)
-- -----------------------------------------------------------------------------
create table if not exists public.parcelas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  venda_id uuid not null references public.vendas(id),
  cliente_id uuid references public.clientes(id),
  numero integer not null check (numero > 0),
  total_parcelas integer not null check (total_parcelas > 0),
  valor numeric(12,2) not null check (valor > 0),
  vencimento date not null,
  origem text not null default 'venda' check (origem in ('venda','saldo_anterior')),
  cancelada boolean not null default false,
  cancelada_em timestamptz,
  motivo_cancelamento text,
  created_at timestamptz not null default now(),
  check (numero <= total_parcelas)
);
create unique index if not exists parcelas_venda_numero_ativa on public.parcelas (venda_id, numero) where not cancelada;
create index if not exists parcelas_user_venc_idx on public.parcelas (user_id, vencimento);
create index if not exists parcelas_venda_idx on public.parcelas (venda_id);
create index if not exists parcelas_cliente_idx on public.parcelas (cliente_id);

-- -----------------------------------------------------------------------------
-- Recebimentos (cada entrada de dinheiro, sempre ligada a uma parcela)
-- -----------------------------------------------------------------------------
create table if not exists public.recebimentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  lote_id uuid not null,                 -- agrupa um pagamento que quitou várias parcelas
  parcela_id uuid not null references public.parcelas(id),
  venda_id uuid not null references public.vendas(id),
  cliente_id uuid references public.clientes(id),
  valor numeric(12,2) not null check (valor > 0),
  data date not null,
  forma_pagamento text not null check (public.forma_pagamento_valida(forma_pagamento, false)),
  observacao text,
  estornado boolean not null default false,
  estornado_em timestamptz,
  motivo_estorno text,
  created_at timestamptz not null default now()
);
create index if not exists recebimentos_user_data_idx on public.recebimentos (user_id, data desc);
create index if not exists recebimentos_parcela_idx on public.recebimentos (parcela_id);
create index if not exists recebimentos_venda_idx on public.recebimentos (venda_id);
create index if not exists recebimentos_lote_idx on public.recebimentos (lote_id);

-- -----------------------------------------------------------------------------
-- RLS: cada usuário só enxerga os próprios registros.
-- Parcelas e recebimentos só são gravados pelas funções transacionais abaixo.
-- -----------------------------------------------------------------------------
alter table public.clientes enable row level security;
alter table public.parcelas enable row level security;
alter table public.recebimentos enable row level security;

drop policy if exists clientes_own_select on public.clientes;
drop policy if exists clientes_own_insert on public.clientes;
drop policy if exists clientes_own_update on public.clientes;
create policy clientes_own_select on public.clientes for select using (auth.uid() = user_id);
create policy clientes_own_insert on public.clientes for insert with check (auth.uid() = user_id);
create policy clientes_own_update on public.clientes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists parcelas_own_select on public.parcelas;
drop policy if exists recebimentos_own_select on public.recebimentos;
create policy parcelas_own_select on public.parcelas for select using (auth.uid() = user_id);
create policy recebimentos_own_select on public.recebimentos for select using (auth.uid() = user_id);

revoke all on public.clientes, public.parcelas, public.recebimentos from anon;
revoke insert, update, delete, truncate on public.parcelas, public.recebimentos from authenticated;
revoke delete, truncate on public.clientes from authenticated;
grant select on public.parcelas, public.recebimentos to authenticated;
grant select, insert, update on public.clientes to authenticated;

-- -----------------------------------------------------------------------------
-- Views (security_invoker: respeitam o RLS de quem consulta)
-- -----------------------------------------------------------------------------
create or replace view public.vw_parcelas with (security_invoker = true) as
select
  p.id, p.user_id, p.venda_id, p.cliente_id, p.numero, p.total_parcelas, p.valor,
  p.vencimento, p.origem, p.cancelada, p.cancelada_em, p.motivo_cancelamento, p.created_at,
  coalesce(r.pago, 0)::numeric(12,2) as valor_pago,
  case when p.cancelada then 0 else greatest(p.valor - coalesce(r.pago, 0), 0) end::numeric(12,2) as saldo,
  r.ultimo_pagamento,
  case
    when p.cancelada then 'Cancelada'
    when coalesce(r.pago, 0) >= p.valor then 'Paga'
    when p.vencimento < public.hoje_br() then 'Vencida'
    when coalesce(r.pago, 0) > 0 then 'Parcialmente paga'
    else 'Pendente'
  end as situacao,
  (not p.cancelada and coalesce(r.pago, 0) > 0 and coalesce(r.pago, 0) < p.valor) as parcialmente_paga,
  case when not p.cancelada and coalesce(r.pago, 0) < p.valor and p.vencimento < public.hoje_br()
       then public.hoje_br() - p.vencimento else 0 end as dias_atraso,
  coalesce(c.nome, v.cliente) as cliente_nome,
  v.data as data_venda, v.total as total_venda, v.status as status_venda
from public.parcelas p
join public.vendas v on v.id = p.venda_id
left join public.clientes c on c.id = p.cliente_id
left join lateral (
  select sum(x.valor) as pago, max(x.data) as ultimo_pagamento
  from public.recebimentos x
  where x.parcela_id = p.id and not x.estornado
) r on true;

create or replace view public.vw_vendas_financeiro with (security_invoker = true) as
select
  v.id, v.user_id, v.data, v.cliente, v.cliente_id, v.status, v.forma_pagamento,
  v.total, v.custo_total, v.lucro, v.created_at,
  coalesce(pa.qtd, 0) as qtd_parcelas,
  coalesce(pa.parcelado, 0)::numeric(12,2) as total_parcelado,
  coalesce(rc.recebido, 0)::numeric(12,2) as recebido_parcelas,
  case when v.status = 'Cancelada' then 0
       else v.total - coalesce(pa.parcelado, 0) + coalesce(rc.recebido, 0) end::numeric(12,2) as valor_recebido,
  case when v.status = 'Cancelada' then 0
       else greatest(coalesce(pa.parcelado, 0) - coalesce(rc.recebido, 0), 0) end::numeric(12,2) as saldo_devedor,
  coalesce(pa.vencido, 0)::numeric(12,2) as saldo_vencido,
  pa.proximo_vencimento
from public.vendas v
left join lateral (
  select count(*) as qtd, sum(vp.valor) as parcelado,
         sum(vp.saldo) filter (where vp.vencimento < public.hoje_br()) as vencido,
         min(vp.vencimento) filter (where vp.saldo > 0) as proximo_vencimento
  from public.vw_parcelas vp where vp.venda_id = v.id and not vp.cancelada
) pa on true
left join lateral (
  select sum(x.valor) as recebido from public.recebimentos x
  where x.venda_id = v.id and not x.estornado
) rc on true;

create or replace view public.vw_clientes_saldo with (security_invoker = true) as
select
  coalesce(vp.cliente_id::text, 'nome:' || lower(trim(vp.cliente_nome))) as chave,
  vp.user_id,
  vp.cliente_id,
  max(vp.cliente_nome) as cliente_nome,
  count(distinct vp.venda_id) as vendas_parceladas,
  sum(vp.valor) filter (where not vp.cancelada)::numeric(12,2) as total_parcelado,
  sum(vp.valor_pago) filter (where not vp.cancelada)::numeric(12,2) as total_pago,
  sum(vp.saldo)::numeric(12,2) as saldo_devedor,
  coalesce(sum(vp.saldo) filter (where vp.vencimento < public.hoje_br()), 0)::numeric(12,2) as saldo_vencido,
  count(*) filter (where vp.situacao = 'Vencida') as parcelas_vencidas,
  min(vp.vencimento) filter (where vp.saldo > 0) as proximo_vencimento,
  max(vp.dias_atraso) as maior_atraso_dias
from public.vw_parcelas vp
where vp.status_venda <> 'Cancelada'
group by 1, 2, 3;

grant select on public.vw_parcelas, public.vw_vendas_financeiro, public.vw_clientes_saldo to authenticated;
revoke all on public.vw_parcelas, public.vw_vendas_financeiro, public.vw_clientes_saldo from anon;

-- -----------------------------------------------------------------------------
-- Funções internas (não executáveis pelo cliente)
-- -----------------------------------------------------------------------------

-- Trava o produto do usuário mesmo se estiver desativado (usado em estornos).
create or replace function public.lock_product_owner_any(p_product_id uuid) returns public.produtos
language plpgsql security definer set search_path = public as $$
declare p public.produtos;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  select * into p from public.produtos where id = p_product_id and user_id = auth.uid() for update;
  if not found then raise exception 'Produto não encontrado ou sem permissão.'; end if;
  return p;
end; $$;

-- Encontra ou cria cliente pelo nome (sem diferenciar maiúsculas/minúsculas).
create or replace function public.obter_cliente(p_cliente_id uuid, p_nome text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  if p_cliente_id is not null then
    select id into cid from public.clientes where id = p_cliente_id and user_id = auth.uid();
    if not found then raise exception 'Cliente não encontrado.'; end if;
    return cid;
  end if;
  if trim(coalesce(p_nome, '')) = '' then raise exception 'Informe o cliente.'; end if;
  select id into cid from public.clientes where user_id = auth.uid() and lower(trim(nome)) = lower(trim(p_nome));
  if found then return cid; end if;
  insert into public.clientes (user_id, nome) values (auth.uid(), trim(p_nome)) returning id into cid;
  return cid;
end; $$;

-- Gera N parcelas que somam exatamente p_valor (centavos de diferença na última).
create or replace function public.gerar_parcelas(
  p_venda_id uuid, p_cliente_id uuid, p_valor numeric, p_num_parcelas integer,
  p_primeiro_vencimento date, p_vencimentos date[], p_origem text
) returns void
language plpgsql security definer set search_path = public as $$
declare base numeric(12,2); resto numeric(12,2); venc date; i integer;
begin
  if p_num_parcelas is null or p_num_parcelas < 1 or p_num_parcelas > 120 then
    raise exception 'Quantidade de parcelas inválida (1 a 120).';
  end if;
  if p_valor is null or p_valor <= 0 then raise exception 'O valor parcelado deve ser maior que zero.'; end if;
  if round(p_valor, 2) <> p_valor then raise exception 'Valor parcelado com mais de 2 casas decimais.'; end if;
  if p_valor < p_num_parcelas * 0.01 then raise exception 'Valor pequeno demais para % parcelas.', p_num_parcelas; end if;
  if p_vencimentos is not null then
    if coalesce(array_length(p_vencimentos, 1), 0) <> p_num_parcelas then
      raise exception 'Informe exatamente % datas de vencimento.', p_num_parcelas;
    end if;
    if array_position(p_vencimentos, null) is not null then raise exception 'Há data de vencimento vazia.'; end if;
  elsif p_primeiro_vencimento is null then
    raise exception 'Informe o primeiro vencimento.';
  end if;
  if exists (select 1 from public.parcelas where venda_id = p_venda_id and not cancelada) then
    raise exception 'Esta venda já possui parcelas ativas.';
  end if;

  base := trunc(p_valor / p_num_parcelas, 2);
  resto := p_valor - base * p_num_parcelas;
  for i in 1..p_num_parcelas loop
    venc := case when p_vencimentos is not null then p_vencimentos[i]
                 else (p_primeiro_vencimento + make_interval(months => i - 1))::date end;
    insert into public.parcelas (user_id, venda_id, cliente_id, numero, total_parcelas, valor, vencimento, origem)
    values (auth.uid(), p_venda_id, p_cliente_id, i, p_num_parcelas,
            case when i = p_num_parcelas then base + resto else base end, venc, p_origem);
  end loop;
end; $$;

-- -----------------------------------------------------------------------------
-- RPC: registrar venda (à vista ou no crediário)
-- Reaproveita registrar_venda (mesma baixa de estoque, custo e lucro de sempre).
-- -----------------------------------------------------------------------------
create or replace function public.registrar_venda_completa(
  p_cliente text,
  p_produto_id uuid,
  p_quantidade integer,
  p_preco_unitario numeric,
  p_data date,
  p_status text,
  p_forma_pagamento text,
  p_cliente_id uuid default null,
  p_num_parcelas integer default null,
  p_primeiro_vencimento date default null,
  p_vencimentos date[] default null,
  p_entrada numeric default 0
) returns uuid
language plpgsql security definer set search_path = public as $$
declare vid uuid; v public.vendas; cid uuid; nome text;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  if p_forma_pagamento is null or not public.forma_pagamento_valida(p_forma_pagamento, true) then
    raise exception 'Forma de pagamento inválida.';
  end if;

  if p_cliente_id is not null or p_forma_pagamento = 'Crediário' then
    cid := public.obter_cliente(p_cliente_id, p_cliente);
    select c.nome into nome from public.clientes c where c.id = cid;
  else
    nome := p_cliente;
  end if;

  vid := public.registrar_venda(nome, p_produto_id, p_quantidade, p_preco_unitario, p_data, coalesce(p_status, 'Pago'));
  update public.vendas set forma_pagamento = p_forma_pagamento, cliente_id = cid where id = vid;

  if p_forma_pagamento = 'Crediário' then
    select * into v from public.vendas where id = vid;
    if coalesce(p_entrada, 0) < 0 or coalesce(p_entrada, 0) >= v.total then
      raise exception 'A entrada deve ser maior ou igual a zero e menor que o total da venda.';
    end if;
    perform public.gerar_parcelas(vid, cid, v.total - coalesce(p_entrada, 0), p_num_parcelas,
                                  p_primeiro_vencimento, p_vencimentos, 'venda');
  elsif p_num_parcelas is not null or coalesce(p_entrada, 0) <> 0 then
    raise exception 'Parcelas e entrada só se aplicam a vendas no crediário.';
  end if;
  return vid;
end; $$;

-- -----------------------------------------------------------------------------
-- RPC: registrar saldo em aberto de uma venda ANTIGA (não altera a venda)
-- -----------------------------------------------------------------------------
create or replace function public.registrar_saldo_venda_existente(
  p_venda_id uuid,
  p_saldo_devedor numeric,
  p_num_parcelas integer,
  p_primeiro_vencimento date,
  p_vencimentos date[] default null,
  p_cliente_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v public.vendas; cid uuid;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  select * into v from public.vendas where id = p_venda_id and user_id = auth.uid() for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v.status = 'Cancelada' then raise exception 'Venda cancelada não pode ter saldo a receber.'; end if;
  if p_saldo_devedor is null or p_saldo_devedor <= 0 or p_saldo_devedor > v.total then
    raise exception 'O saldo devedor deve ser maior que zero e no máximo o total da venda (%).', v.total;
  end if;
  cid := public.obter_cliente(coalesce(p_cliente_id, v.cliente_id), v.cliente);
  perform public.gerar_parcelas(v.id, cid, p_saldo_devedor, p_num_parcelas,
                                p_primeiro_vencimento, p_vencimentos, 'saldo_anterior');
end; $$;

-- -----------------------------------------------------------------------------
-- RPC: registrar recebimento
--   * com p_parcela_id: paga aquela parcela (antecipação incluída)
--   * sem p_parcela_id: distribui nas parcelas em aberto, da mais antiga para a mais nova
--   Nunca aceita valor acima do saldo.
-- -----------------------------------------------------------------------------
create or replace function public.registrar_recebimento(
  p_venda_id uuid,
  p_valor numeric,
  p_data date,
  p_forma_pagamento text,
  p_observacao text default null,
  p_parcela_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v public.vendas; lote uuid := gen_random_uuid(); restante numeric(12,2); r record;
  pago numeric(12,2); saldo numeric(12,2); parte numeric(12,2); total_aberto numeric(12,2);
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'O valor recebido deve ser maior que zero.'; end if;
  if round(p_valor, 2) <> p_valor then raise exception 'Valor com mais de 2 casas decimais.'; end if;
  if p_data is null then raise exception 'Informe a data do recebimento.'; end if;
  if p_data > public.hoje_br() then raise exception 'A data do recebimento não pode ser futura.'; end if;
  if p_forma_pagamento is null or not public.forma_pagamento_valida(p_forma_pagamento, false) then
    raise exception 'Forma de pagamento inválida.';
  end if;

  select * into v from public.vendas where id = p_venda_id and user_id = auth.uid() for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v.status = 'Cancelada' then raise exception 'Venda cancelada não aceita recebimentos.'; end if;

  -- trava as parcelas da venda
  perform 1 from public.parcelas where venda_id = v.id and not cancelada for update;

  select coalesce(sum(p.valor - coalesce((select sum(x.valor) from public.recebimentos x
                                          where x.parcela_id = p.id and not x.estornado), 0)), 0)
    into total_aberto
  from public.parcelas p where p.venda_id = v.id and not p.cancelada;
  if total_aberto <= 0 then raise exception 'Esta venda não tem saldo em aberto.'; end if;

  restante := p_valor;
  for r in
    select p.* from public.parcelas p
    where p.venda_id = v.id and not p.cancelada
      and (p_parcela_id is null or p.id = p_parcela_id)
    order by p.vencimento, p.numero
  loop
    select coalesce(sum(valor), 0) into pago from public.recebimentos where parcela_id = r.id and not estornado;
    saldo := r.valor - pago;
    continue when saldo <= 0;
    parte := least(saldo, restante);
    insert into public.recebimentos (user_id, lote_id, parcela_id, venda_id, cliente_id, valor, data, forma_pagamento, observacao)
    values (auth.uid(), lote, r.id, v.id, r.cliente_id, parte, p_data, p_forma_pagamento, nullif(trim(coalesce(p_observacao, '')), ''));
    restante := restante - parte;
    exit when restante = 0;
  end loop;

  if p_parcela_id is not null and not exists (select 1 from public.recebimentos where lote_id = lote) then
    raise exception 'Parcela não encontrada ou já quitada.';
  end if;
  if restante > 0 then
    raise exception 'Valor maior que o saldo em aberto (saldo: %).',
      case when p_parcela_id is null then total_aberto else p_valor - restante end;
  end if;
  return lote;
end; $$;

-- -----------------------------------------------------------------------------
-- RPC: estornar recebimento (estorna o pagamento inteiro/lote; registro é preservado)
-- -----------------------------------------------------------------------------
create or replace function public.estornar_recebimento(p_recebimento_id uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = public as $$
declare rec public.recebimentos;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  if trim(coalesce(p_motivo, '')) = '' then raise exception 'Informe o motivo do estorno.'; end if;
  select * into rec from public.recebimentos where id = p_recebimento_id and user_id = auth.uid() for update;
  if not found then raise exception 'Recebimento não encontrado.'; end if;
  if rec.estornado then raise exception 'Este recebimento já foi estornado.'; end if;
  update public.recebimentos
     set estornado = true, estornado_em = now(), motivo_estorno = trim(p_motivo)
   where lote_id = rec.lote_id and user_id = auth.uid() and not estornado;
end; $$;

-- -----------------------------------------------------------------------------
-- RPC: cancelar parcelamento (correção de lançamento). Só sem recebimentos válidos.
-- A venda continua intacta; as parcelas ficam guardadas como canceladas.
-- -----------------------------------------------------------------------------
create or replace function public.cancelar_parcelamento(p_venda_id uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = public as $$
declare v public.vendas;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado.'; end if;
  if trim(coalesce(p_motivo, '')) = '' then raise exception 'Informe o motivo.'; end if;
  select * into v from public.vendas where id = p_venda_id and user_id = auth.uid() for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if exists (select 1 from public.recebimentos where venda_id = v.id and not estornado) then
    raise exception 'Estorne os recebimentos desta venda antes de cancelar o parcelamento.';
  end if;
  if not exists (select 1 from public.parcelas where venda_id = v.id and not cancelada) then
    raise exception 'Esta venda não tem parcelas ativas.';
  end if;
  update public.parcelas set cancelada = true, cancelada_em = now(), motivo_cancelamento = trim(p_motivo)
   where venda_id = v.id and not cancelada;
end; $$;

-- -----------------------------------------------------------------------------
-- CORREÇÃO: cancelar_venda
--   * antes falhava se o produto tivesse sido desativado;
--   * agora exige estornar recebimentos antes e cancela as parcelas em aberto.
--   Devolução ao estoque e ao custo: idêntica à versão anterior.
-- -----------------------------------------------------------------------------
create or replace function public.cancelar_venda(p_venda_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.vendas; i record; p public.produtos; novo integer; novo_pool numeric;
begin
  select * into v from public.vendas where id = p_venda_id and user_id = auth.uid() for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v.status = 'Cancelada' then return; end if;
  if exists (select 1 from public.recebimentos where venda_id = p_venda_id and not estornado) then
    raise exception 'Esta venda tem recebimentos registrados. Estorne os recebimentos antes de cancelar a venda.';
  end if;
  for i in select * from public.venda_itens where venda_id = p_venda_id loop
    p := public.lock_product_owner_any(i.produto_id);
    novo := p.estoque_atual + i.quantidade;
    novo_pool := round(p.custo_estoque_total + (i.custo_unitario * i.quantidade), 2);
    perform set_config('app.stock_operation', '1', true);
    update public.produtos set estoque_atual = novo, custo_estoque_total = novo_pool,
      preco_custo = case when novo > 0 then round(novo_pool / novo, 2) else 0 end where id = p.id;
    insert into public.movimentacoes_estoque (user_id, produto_id, tipo, quantidade, estoque_anterior, estoque_novo, motivo, referencia_tipo, referencia_id)
    values (auth.uid(), p.id, 'Entrada', i.quantidade, p.estoque_atual, novo, 'Estorno de venda', 'venda_cancelada', p_venda_id);
  end loop;
  update public.parcelas set cancelada = true, cancelada_em = now(), motivo_cancelamento = 'Venda cancelada'
   where venda_id = p_venda_id and not cancelada;
  update public.vendas set status = 'Cancelada' where id = p_venda_id;
end; $$;

-- -----------------------------------------------------------------------------
-- CORREÇÃO: atualizar_status_compra
--   * o estorno de compra recebida inseria 10 valores em 9 colunas (sempre falhava);
--   * o estorno passa a funcionar mesmo com o produto desativado.
--   Demais regras idênticas à versão anterior.
-- -----------------------------------------------------------------------------
create or replace function public.atualizar_status_compra(p_compra_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.compras; i record; p public.produtos; novo integer; novo_pool numeric;
begin
  select * into c from public.compras where id = p_compra_id and user_id = auth.uid() for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if p_status not in ('Em análise','Em rota','Recebido','Cancelada') then raise exception 'Status inválido.'; end if;
  if c.status = 'Cancelada' then raise exception 'Compra já cancelada.'; end if;
  if c.status = 'Recebido' and p_status not in ('Recebido','Cancelada') then
    raise exception 'Uma compra já recebida só pode permanecer recebida ou ser cancelada.';
  end if;
  if c.status <> 'Recebido' and p_status = 'Recebido' then
    for i in select * from public.compra_itens where compra_id = p_compra_id loop
      p := public.assert_product_owner(i.produto_id);
      novo := p.estoque_atual + i.quantidade;
      novo_pool := round(p.custo_estoque_total + i.total, 2);
      perform set_config('app.stock_operation', '1', true);
      update public.produtos set estoque_atual = novo, custo_estoque_total = novo_pool,
        preco_custo = case when novo > 0 then round(novo_pool / novo, 2) else 0 end where id = p.id;
      insert into public.movimentacoes_estoque (user_id, produto_id, tipo, quantidade, estoque_anterior, estoque_novo, motivo, referencia_tipo, referencia_id, data)
      values (auth.uid(), p.id, 'Entrada', i.quantidade, p.estoque_atual, novo, 'Compra recebida', 'compra', p_compra_id, c.data);
    end loop;
  elsif c.status = 'Recebido' and p_status = 'Cancelada' then
    if exists (
      select 1 from public.movimentacoes_estoque m
      join public.compra_itens ci on ci.produto_id = m.produto_id
      where ci.compra_id = p_compra_id
        and m.created_at > coalesce(c.recebida_em, c.created_at)
        and not (m.referencia_tipo = 'compra' and m.referencia_id = p_compra_id)
    ) then
      raise exception 'Não é possível cancelar uma compra recebida depois que o estoque desse produto já foi movimentado. Faça um ajuste de estoque em vez do estorno.';
    end if;
    for i in select * from public.compra_itens where compra_id = p_compra_id loop
      p := public.lock_product_owner_any(i.produto_id);
      if p.estoque_atual < i.quantidade then raise exception 'Não é possível cancelar a compra: o estoque atual não comporta o estorno.'; end if;
      novo := p.estoque_atual - i.quantidade;
      novo_pool := round(p.custo_estoque_total - i.total, 2);
      if novo_pool < 0 then raise exception 'Custo do estoque inconsistente; não foi possível estornar a compra.'; end if;
      perform set_config('app.stock_operation', '1', true);
      update public.produtos set estoque_atual = novo, custo_estoque_total = novo_pool,
        preco_custo = case when novo > 0 then round(novo_pool / novo, 2) else 0 end where id = p.id;
      insert into public.movimentacoes_estoque (user_id, produto_id, tipo, quantidade, estoque_anterior, estoque_novo, motivo, referencia_tipo, referencia_id, data)
      values (auth.uid(), p.id, 'Saída', -i.quantidade, p.estoque_atual, novo, 'Estorno de compra', 'compra_cancelada', p_compra_id, current_date);
    end loop;
  end if;
  update public.compras
     set status = p_status,
         recebida_em = case when p_status = 'Recebido' and recebida_em is null then now() else recebida_em end
   where id = p_compra_id;
end; $$;

-- -----------------------------------------------------------------------------
-- CORREÇÃO DE SEGURANÇA: protect_product_stock
--   A trava comparava current_setting(...) <> '1'. Numa conexão onde a variável
--   nunca foi definida o resultado é NULL e a trava era ignorada, permitindo
--   alterar estoque/custo direto pela API. Agora NULL também é bloqueado.
-- -----------------------------------------------------------------------------
create or replace function public.protect_product_stock() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.stock_operation', true), '') <> '1' then
    if new.estoque_atual is distinct from old.estoque_atual
       or new.custo_estoque_total is distinct from old.custo_estoque_total
       or new.preco_custo is distinct from old.preco_custo then
      raise exception 'Estoque e custo médio só podem ser alterados por operações de estoque.';
    end if;
  end if;
  return new;
end; $$;

-- -----------------------------------------------------------------------------
-- RPC de leitura: resumo financeiro calculado no banco (sem limite de 1000 linhas)
-- security invoker: respeita o RLS de quem chama.
-- -----------------------------------------------------------------------------
create or replace function public.resumo_financeiro(p_inicio date, p_fim date) returns jsonb
language sql stable security invoker set search_path = public as $$
with
vf as (select * from public.vw_vendas_financeiro where status <> 'Cancelada'),
vp as (select * from vf where data between p_inicio and p_fim),
itens as (
  select vi.produto_id, pr.nome, pr.categoria, sum(vi.quantidade) as qtd, sum(vi.total) as faturamento,
         sum(vi.total - vi.custo_unitario * vi.quantidade) as lucro
  from public.venda_itens vi
  join vp on vp.id = vi.venda_id
  join public.produtos pr on pr.id = vi.produto_id
  group by 1, 2, 3
),
rec as (
  select coalesce(sum(r.valor), 0) as recebido_parcelas
  from public.recebimentos r join public.vendas v on v.id = r.venda_id
  where not r.estornado and v.status <> 'Cancelada' and r.data between p_inicio and p_fim
),
par as (select * from public.vw_parcelas where not cancelada and status_venda <> 'Cancelada'),
est as (select * from public.produtos where ativo),
dias as (
  select d.data,
         coalesce(sum(vp.total), 0) as faturamento, coalesce(sum(vp.lucro), 0) as lucro,
         coalesce(sum(vp.custo_total), 0) as custo, count(vp.id) as vendas
  -- série começa na primeira venda do período (evita milhares de dias vazios em "desde o início")
  from (select generate_series(greatest(p_inicio, coalesce((select min(data) from vp), p_fim)), p_fim, interval '1 day')::date as data) d
  left join vp on vp.data = d.data
  group by d.data
)
select jsonb_build_object(
  'periodo', jsonb_build_object('inicio', p_inicio, 'fim', p_fim),
  'vendas', jsonb_build_object(
     'quantidade', (select count(*) from vp),
     'itens', (select coalesce(sum(qtd), 0) from itens),
     'faturamento', (select coalesce(sum(total), 0) from vp),
     'custo', (select coalesce(sum(custo_total), 0) from vp),
     'lucro', (select coalesce(sum(lucro), 0) from vp),
     'a_vista', (select coalesce(sum(total - total_parcelado), 0) from vp),
     'parcelado', (select coalesce(sum(total_parcelado), 0) from vp),
     'por_forma', (select coalesce(jsonb_object_agg(f, t), '{}'::jsonb) from
                    (select coalesce(forma_pagamento, 'Não informada') f, sum(total) t from vp group by 1) x)
  ),
  'recebimentos', jsonb_build_object(
     'a_vista_e_entradas', (select coalesce(sum(total - total_parcelado), 0) from vp),
     'parcelas', (select recebido_parcelas from rec),
     'total', (select coalesce(sum(total - total_parcelado), 0) from vp) + (select recebido_parcelas from rec)
  ),
  'contas_a_receber', jsonb_build_object(
     'em_aberto', (select coalesce(sum(saldo), 0) from par),
     'vencido', (select coalesce(sum(saldo), 0) from par where vencimento < public.hoje_br()),
     'a_vencer_30_dias', (select coalesce(sum(saldo), 0) from par where vencimento between public.hoje_br() and public.hoje_br() + 30),
     'parcelas_vencidas', (select count(*) from par where situacao = 'Vencida'),
     'clientes_devedores', (select count(distinct coalesce(cliente_id::text, cliente_nome)) from par where saldo > 0)
  ),
  'compras', jsonb_build_object(
     'recebidas_no_periodo', (select coalesce(sum(total), 0) from public.compras where status = 'Recebido' and data between p_inicio and p_fim),
     'pendentes', (select coalesce(sum(total), 0) from public.compras where status in ('Em análise','Em rota'))
  ),
  'estoque', jsonb_build_object(
     'produtos_ativos', (select count(*) from est),
     'unidades', (select coalesce(sum(estoque_atual), 0) from est),
     'custo_total', (select coalesce(sum(custo_estoque_total), 0) from est),
     'valor_venda_potencial', (select coalesce(sum(estoque_atual * preco_venda), 0) from est),
     'sem_estoque', (select count(*) from est where estoque_atual = 0),
     'estoque_baixo', (select count(*) from est where estoque_atual > 0 and estoque_atual <= estoque_minimo)
  ),
  'mais_vendidos', (select coalesce(jsonb_agg(x order by x.qtd desc, x.faturamento desc), '[]'::jsonb)
                    from (select * from itens order by qtd desc, faturamento desc limit 5) x),
  'maior_margem', (select coalesce(jsonb_agg(x order by x.margem desc), '[]'::jsonb)
                   from (select *, round(lucro / nullif(faturamento, 0) * 100, 1) as margem from itens
                         where faturamento > 0 order by lucro / faturamento desc limit 5) x),
  'por_dia', (select coalesce(jsonb_agg(d order by d.data), '[]'::jsonb) from dias d)
)
$$;

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
revoke all on function public.lock_product_owner_any(uuid) from public, anon, authenticated;
revoke all on function public.obter_cliente(uuid, text) from public, anon, authenticated;
revoke all on function public.gerar_parcelas(uuid, uuid, numeric, integer, date, date[], text) from public, anon, authenticated;

revoke all on function public.registrar_venda_completa(text, uuid, integer, numeric, date, text, text, uuid, integer, date, date[], numeric) from public, anon;
revoke all on function public.registrar_saldo_venda_existente(uuid, numeric, integer, date, date[], uuid) from public, anon;
revoke all on function public.registrar_recebimento(uuid, numeric, date, text, text, uuid) from public, anon;
revoke all on function public.estornar_recebimento(uuid, text) from public, anon;
revoke all on function public.cancelar_parcelamento(uuid, text) from public, anon;
revoke all on function public.resumo_financeiro(date, date) from public, anon;
revoke all on function public.cancelar_venda(uuid) from public, anon;
revoke all on function public.atualizar_status_compra(uuid, text) from public, anon;

grant execute on function public.registrar_venda_completa(text, uuid, integer, numeric, date, text, text, uuid, integer, date, date[], numeric) to authenticated;
grant execute on function public.registrar_saldo_venda_existente(uuid, numeric, integer, date, date[], uuid) to authenticated;
grant execute on function public.registrar_recebimento(uuid, numeric, date, text, text, uuid) to authenticated;
grant execute on function public.estornar_recebimento(uuid, text) to authenticated;
grant execute on function public.cancelar_parcelamento(uuid, text) to authenticated;
grant execute on function public.resumo_financeiro(date, date) to authenticated;
grant execute on function public.cancelar_venda(uuid) to authenticated;
grant execute on function public.atualizar_status_compra(uuid, text) to authenticated;
grant execute on function public.hoje_br() to authenticated;
grant execute on function public.forma_pagamento_valida(text, boolean) to authenticated;

commit;
