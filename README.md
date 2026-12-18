# Meu Estoque

Sistema de gestão de compra e venda de produtos físicos: estoque, compras, vendas (à vista e no crediário), contas a receber, relatórios e metas.
React 19 + Vite + Supabase (PostgreSQL com RLS).

## Rodar no computador

Requer Node.js 20 ou superior.

```bash
npm install      # instala as dependências (necessário na primeira vez)
npm run dev      # abre em http://localhost:5173
```

Outros comandos: `npm run lint` (verifica o código) e `npm run build` (gera a versão de produção em `dist/`).

O arquivo `.env` (nunca vai para o GitHub) precisa ter:

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sua-chave-publicavel
```

> ⚠️ As telas novas (Contas a receber, formas de pagamento, Dashboard por período) precisam da migration
> `supabase/migrations/20261218_01_contas_a_receber.sql` aplicada no banco. Sem ela essas telas mostram
> um aviso de erro; as telas antigas continuam funcionando.

## Banco de dados

| Arquivo | Para que serve |
|---|---|
| `supabase/migrations/20261218_01_contas_a_receber.sql` | Migration **aditiva** pendente (contas a receber + correções). Ver `supabase/COMO_APLICAR.md`. |
| `supabase/verificar_integridade.sql` | Consulta **somente leitura** que gera uma assinatura de cada tabela. Rode antes e depois de qualquer mudança: tem de dar igual. |
| `supabase/tests/testes_banco.sql` | 105 testes automáticos das regras financeiras. **Só em banco de teste.** |
| `supabase/schema.sql` | Estrutura original, só para criar um banco **vazio**. **Nunca rode num banco com dados.** |

## Regras do negócio

**Estoque**
- Produto novo começa com estoque zero. Estoque e custo médio só mudam por compra recebida, venda, cancelamento ou ajuste (o banco bloqueia alteração direta).
- Compra recebida soma unidades e recalcula o custo médio ponderado. Compra em análise/em rota não mexe no estoque.
- Venda baixa o estoque e grava o custo médio do momento. Não é possível vender mais do que o estoque.
- Cancelar venda devolve as unidades e o custo. Cancelar compra recebida só é permitido se o produto não foi movimentado depois.
- Produtos com histórico não são apagados, apenas desativados.

**Vendas, parcelas e recebimentos**
- **Venda** = operação comercial. Define faturamento, custo e lucro **uma única vez**.
- **Parcela** = obrigação de pagamento ligada a uma venda. Venda no "Crediário" gera N parcelas que somam exatamente o valor parcelado (diferença de centavos na última).
- **Recebimento** = dinheiro que entrou numa parcela. **Não** cria venda, **não** altera faturamento nem lucro e **não** mexe no estoque.
- Uma parcela pode ser paga em várias vezes. Um pagamento pode quitar várias parcelas. É possível antecipar e quitar tudo.
- Estorno de recebimento não apaga nada: o registro fica marcado como estornado, com o motivo.
- Valor recebido de uma venda = total − parcelas + recebimentos válidos. Venda sem parcelas = recebida na data da venda.
- Para vendas antigas que o cliente ainda está pagando: "Contas a receber → Saldo de venda antiga" (ou o ícone de calendário na lista de vendas). Cria só as parcelas do saldo; a venda não é alterada.

## Segurança
- RLS por usuário (`auth.uid()`) em todas as tabelas do sistema.
- Vendas, compras, parcelas e recebimentos só são gravados por funções transacionais no banco.
- Cadastro público removido da tela de login. **Também desative em:** Supabase → Authentication → Sign In / Providers → "Allow new users to sign up".
- `.env` está no `.gitignore`.

## Publicação
O projeto na Vercel publica automaticamente cada `push` no branch `main` do GitHub. Publique somente depois de aplicar a migration no banco.
