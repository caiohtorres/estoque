# Como aplicar a migration 20261218_01 em produção

**Só faça isso depois de revisar e autorizar.** A migration é aditiva: não apaga, não altera e não recalcula nenhum registro existente.

## Ordem recomendada

1. **Backup.** Já existe um backup de 18/12/2026 em `backup-supabase-2026-12-18/`. Se houve movimento desde então, faça um novo.
2. **Assinatura "antes".** No Supabase → SQL Editor, rode `supabase/verificar_integridade.sql` e guarde o resultado.
   Referência de 18/12/2026:

   | tabela | linhas | assinatura |
   |---|---|---|
   | categories | 7 | 03bd42acf095383ddd10c13197bb0e9c |
   | compra_itens | 69 | aa0f099068db3e22aa01203fcbc70284 |
   | compras | 69 | af1383d4f3a42d05ff33ed7974a45960 |
   | metas | 3 | 089cfee80b5fc5164320549d2ba1bae4 |
   | movimentacoes_estoque | 143 | 4c9bfbb583a22c17f6e74e30d9943fc5 |
   | produtos | 49 | 46cd07fee709033c1bae8b7748195d0a |
   | venda_itens | 65 | 08be968f66056e62134942b414996457 |
   | vendas | 65 | 94520aa004181a73c8e5888ed0995285 |
   | TOTAIS | | faturamento 22018.83 · lucro 6160.24 · custo das vendas 15858.59 · estoque 61 un. · custo do estoque 3147.18 · compras recebidas 20043.56 |

3. **Aplicar.** Cole o arquivo `migrations/20261218_01_contas_a_receber.sql` **inteiro** no SQL Editor e execute.
   Ele roda dentro de `begin … commit`: se qualquer comando falhar, nada é aplicado.
4. **Assinatura "depois".** Rode de novo `verificar_integridade.sql`. **Tem de ser idêntico ao passo 2.**
   Se algo for diferente, não publique o app e investigue.
5. **Bloquear cadastro público.** Authentication → Sign In / Providers → desligar "Allow new users to sign up".
6. **Publicar o app.** Faça o `push` para o `main` (a Vercel publica sozinha).

## O que a migration cria

- Tabelas `clientes`, `parcelas` e `recebimentos`, com RLS por usuário. O app não grava parcelas nem recebimentos diretamente.
- Colunas **opcionais** `vendas.forma_pagamento` e `vendas.cliente_id`. Nas vendas antigas ficam vazias e aparecem como "Não informada".
- Views `vw_parcelas`, `vw_vendas_financeiro` e `vw_clientes_saldo` (`security_invoker`: respeitam o RLS).
- Funções: `registrar_venda_completa`, `registrar_saldo_venda_existente`, `registrar_recebimento`, `estornar_recebimento`, `cancelar_parcelamento` e `resumo_financeiro`, mais funções internas não executáveis pelo app.
- Correções em 3 funções existentes (`create or replace`, sem tocar em dados):
  - `atualizar_status_compra`: cancelar compra recebida sempre dava erro.
  - `cancelar_venda`: não cancelava venda de produto desativado. Agora também cancela as parcelas e exige estornar os recebimentos antes.
  - `protect_product_stock`: a trava de estoque/custo podia ser contornada numa conexão nova (estoque alterável direto pela API).

## Como desfazer (se for preciso)

Os objetos novos podem ser removidos sem afetar nada antigo. Isso só é seguro **enquanto não houver parcelas ou recebimentos reais lançados**, porque apaga esses lançamentos:

```sql
begin;
drop view if exists public.vw_clientes_saldo, public.vw_vendas_financeiro, public.vw_parcelas;
drop table if exists public.recebimentos, public.parcelas;
alter table public.vendas drop constraint if exists vendas_forma_pagamento_check;
alter table public.vendas drop column if exists cliente_id, drop column if exists forma_pagamento;
drop table if exists public.clientes;
commit;
```

**Em seguida é obrigatório** voltar `cancelar_venda`, `atualizar_status_compra` e `protect_product_stock` à versão antiga, porque a versão nova de `cancelar_venda` consulta as tabelas removidas. O código antigo está em `backup-supabase-2026-12-18/schema_atual.sql`. As funções novas (`registrar_venda_completa` etc.) podem ser removidas com `drop function`.
