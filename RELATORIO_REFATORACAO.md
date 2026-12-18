# Relatório da refatoração — Meu Estoque
**Data:** 18/12/2026 · **Branch local:** `refatoracao-2026-12` (1 commit local; **nada foi enviado ao GitHub nem publicado**)

---

## 1. Diagnóstico inicial

| Item | Situação encontrada |
|---|---|
| Código em produção | Vercel `estoque` → ctx-vendas.vercel.app, publicado do GitHub `caiohtorres/estoque`, branch `main`, commit `2bade87` ("Initial release", 28/09). Confirmado comparando o JavaScript publicado. |
| Pasta `C:\Users\torre\meu-estoque` | Era só o template inicial do Vite (tela "Count is 0" e um Login solto), sem o sistema. |
| Banco | Supabase `zytdjadzhtmmrmhrikwr` (plano Free, projeto único, sem ambiente de teste), PostgreSQL 17, 1 usuário. |
| Stack | React 19, Vite 7, React Router 7, Supabase JS 2, Chart.js 4, lucide-react. |
| Dados reais | 49 produtos (61 unidades), 69 compras, 65 vendas (58 pagas e 7 canceladas), 143 movimentações e 3 metas. Faturamento R$ 22.018,83 e lucro R$ 6.160,24. |
| Integridade dos dados | **Sem inconsistências.** O estoque de cada produto bate com a soma das movimentações, o custo médio bate com o custo total, toda venda e compra tem o seu item e lucro = faturamento − custo. |

## 2. Problemas encontrados

**Bugs (em produção):**
1. **Cancelar compra já recebida sempre dava erro.** A função gravava 10 valores em 9 colunas.
2. **Não era possível cancelar venda de produto desativado.**
3. **Falha de segurança: o estoque e o custo podiam ser alterados direto pela API.** A trava do banco usava `current_setting(...) <> '1'`, que dá NULL numa conexão nova, e aí a trava era pulada. Demonstrado numa cópia do banco, com rollback. Os seus dados **não** foram afetados (o estoque de todos os produtos bate com o histórico).
4. Em Compras, mudar o status no seletor (para "Recebido" ou "Cancelada") e o botão de cancelar aplicavam **sem confirmação**.
5. Dashboard e relatórios baixavam todas as vendas e somavam no navegador. O Supabase devolve no máximo 1.000 linhas por consulta: acima disso, os totais ficariam errados sem aviso.
6. A tela de login permitia **qualquer pessoa criar conta**.
7. O `README.md` mandava rodar o `schema.sql` inteiro, e esse arquivo recria as políticas. Num banco com dados ele não deve ser usado.
8. Na pasta local, o `.gitignore` do template **não ignorava o `.env`**.

**Pontos que só documentei (não alterei, por decisão sua):**
- 9 tabelas antigas em inglês (`categories` com 7 linhas, e `products`, `sales`, `lots`, `purchases` etc. vazias) têm políticas que permitem a **qualquer usuário logado** ler e alterar o conteúdo delas. Com o cadastro público bloqueado, o risco cai bastante.
- Se o usuário for apagado no Supabase Auth, todos os dados são apagados em cascata (`on delete cascade`). As tabelas novas **não** usam cascata.
- Quando o estoque de um produto zera, o banco zera também o custo médio. A tela agora mostra "—" nesses casos, em vez de uma margem falsa de 100%.

## 3. Funcionalidades novas

**Contas a receber** (menu "Contas a receber"):
- Venda no **Crediário** direto na tela de Vendas: nº de parcelas, 1º vencimento ou datas personalizadas, entrada opcional e prévia das parcelas (diferença de centavos na última: R$ 100 em 3x = 33,33 + 33,33 + 33,34).
- **Uma venda e N parcelas.** Faturamento, lucro e baixa de estoque acontecem uma única vez, na venda.
- Recebimento parcial ou total, parcela paga em várias vezes, um pagamento que quita várias parcelas, antecipação e "Quitar tudo".
- Situação de cada parcela: Pendente, Parcialmente paga, Vencida (com dias de atraso) e Paga. O atraso é calculado pela data do Brasil.
- Por cliente: total parcelado, pago, saldo, vencido, próximo vencimento e **histórico completo** de vendas, parcelas e pagamentos.
- **Estorno** de recebimento com motivo obrigatório; o registro fica no histórico, riscado.
- **Saldo de venda antiga:** para vendas já registradas que o cliente ainda está pagando. Cria só as parcelas do que falta; a venda não é alterada.
- Indicadores: total a receber, vencido, vence em 30 dias, recebido no mês; exportação CSV.
- Clientes cadastrados automaticamente pelo nome nas vendas no crediário, com sugestão de nome no formulário.

**Estoque** (a página existente virou a visão completa, só de consulta):
- Todos os produtos com quantidade, mínimo, custo médio, preço, margem, valor investido, valor potencial e situação (sem estoque, estoque baixo, disponível).
- Totais: unidades, investido, potencial e lucro potencial estimado.
- Busca, filtro por categoria e disponibilidade, inativos opcionais, 7 ordenações, paginação de 25 e CSV.
- Clique no produto: detalhes e histórico de vendas, compras e movimentações.
- O ajuste de saldo continua disponível num botão separado, com motivo obrigatório.

**Dashboard e Relatórios:**
- Filtro de período (hoje, semana, mês, 30 dias, mês passado, ano, desde o início ou datas livres).
- Faturamento, lucro, margem, recebido no período (à vista e entradas + parcelas), ticket médio, a receber, vencido, investido em estoque, mais vendidos, maior margem, vencimentos dos próximos 7 dias e estoque baixo.
- Os números são calculados **no banco**, sem o limite de 1.000 linhas.
- Relatórios em 3 abas: Vendas e lucro, Financeiro (forma de pagamento, recebimentos, vencidas) e Estoque (por categoria), com CSV.
- Forma de pagamento nas vendas novas (Dinheiro, Pix, Débito, Crédito, Transferência, Boleto, Outro, Crediário).

## 4. Melhorias gerais
- Confirmações para operações importantes (cancelar venda ou compra, receber compra, desativar produto, estornar) e aviso de venda com prejuízo.
- Mensagens de sucesso e erro (toasts), estados de carregamento e mensagens de erro em português.
- Valores aceitam vírgula ("10,50"); validações no formulário e no banco.
- Responsivo: no celular (375px) e no tablet (768px), as tabelas viram cartões, sem rolagem lateral.
- Código reescrito de forma legível: Vendas, Compras, Produtos, Estoque e Dashboard estavam "espremidos" em uma linha. Componentes e serviços reaproveitados (Modal, StatCard, filtro de período, CSV, parcelas), páginas carregadas sob demanda e build sem avisos.
- Listas de Vendas e Compras com "Mostrar mais" (30 por vez).

## 5. Arquivos
**Novos:** `src/pages/ContasReceber.jsx`, `src/components/{FeedbackProvider,Modal,PeriodFilter,StatCard,States}.jsx`, `src/components/receber/{ReceberModal,ParcelasForm,SaldoAntigoModal,ClienteDetalhe}.jsx`, `src/components/estoque/ProdutoDetalhe.jsx`, `src/hooks/{useFeedback,useResumo}.js`, `src/lib/{csv,estoque,parcelas,feedbackContext}.js`, `supabase/migrations/20261218_01_contas_a_receber.sql`, `supabase/{COMO_APLICAR.md,verificar_integridade.sql}`, `supabase/tests/testes_banco.sql`, `tests/e2e/*`, `.env.example`.
**Modificados:** `src/App.jsx`, `src/pages/{Dashboard,Vendas,Compras,Produtos,Estoque,Relatorios,Login}.jsx`, `src/components/Sidebar.jsx`, `src/hooks/{useOperacoes,useProdutos}.js`, `src/lib/{format,date,stock}.js`, `src/index.css`, `vite.config.js`, `eslint.config.js`, `README.md`, `supabase/schema.sql` (só um aviso no topo).
**Sem alteração:** `Metas.jsx`, `Header.jsx`, `Layout.jsx`, `PageHeader.jsx`, `main.jsx`, `supabase.js`, `package.json`, `package-lock.json`.
O diff completo em relação ao GitHub está em `refatoracao.patch`.

## 6–7. Banco de dados e migrations
- **Nenhuma migration foi executada em produção.** O banco real não foi alterado em nada: no backup e nas verificações usei só `SELECT`.
- **Pendente de aprovação:** `supabase/migrations/20261218_01_contas_a_receber.sql`, 100% aditiva e transacional. Passo a passo e reversão (testada) em `supabase/COMO_APLICAR.md`.
- Ela cria as tabelas `clientes`, `parcelas` e `recebimentos`, as colunas opcionais `vendas.forma_pagamento` e `vendas.cliente_id`, 3 views, 6 funções e as correções das 3 funções com bug.

## 8. Testes (todos numa cópia local do banco, idêntica byte a byte à produção)
- **Banco: 105 de 105.** Inclui o exemplo obrigatório de R$ 1.000 em 5x (uma venda, 5 × R$ 200, lucro uma vez, baixa de 1 unidade), centavos, pagamento parcial, parcela paga em 2 vezes, distribuição entre parcelas, antecipação, quitação, atraso, entrada, venda antiga, estorno, cancelamentos, bloqueios (valor acima do saldo, data futura, estoque negativo, escrita direta), isolamento entre usuários (RLS), resumo financeiro e **"recebimentos não criam venda, faturamento, lucro nem movimento de estoque"**.
- **Navegador: 76 de 76.** Playwright com Chrome nas telas reais: Dashboard (números históricos exatos), Estoque (totais, filtros, ordenação, paginação, detalhe, somente leitura), venda de R$ 1.000 em 5x, recebimentos, estorno, saldo de venda antiga, compras (receber e cancelar recebida), produtos (criar, editar, desativar), relatórios e CSV, celular e tablet sem rolagem lateral, login sem cadastro e rota protegida, **console sem erros** e **nenhuma requisição de API com erro**.
- Lint sem avisos e build de produção sem avisos.
- **Limitação:** os testes usaram uma API que imita a do Supabase (PostgREST), porque o download do servidor oficial foi bloqueado no meu ambiente. O banco, o RLS e as funções são os reais. O login de verdade (senha) não foi testado; usei uma sessão simulada.
- Os testes corrigiram 2 bugs das telas novas antes da entrega: o botão "Receber" abria o modal vazio e a lista de produtos de Vendas não atualizava o estoque após uma venda.

## 9. Pendências que precisam da sua atenção
1. **Aplicar a migration** (com a sua autorização), seguindo `supabase/COMO_APLICAR.md`. Sem ela, as telas novas mostram aviso de erro.
2. **Desativar o cadastro público** no Supabase (Authentication → "Allow new users to sign up").
3. **Publicar:** depois de aplicar a migration, fazer o `push` para o `main` (a Vercel publica sozinha). Nada foi enviado.
4. Cadastrar as vendas antigas que ainda têm saldo, em Contas a receber → "Saldo de venda antiga".
5. Decidir depois sobre as tabelas antigas em inglês e o apagar em cascata (item 2).
6. Mudança de exibição: o "valor do estoque" agora usa o custo exato (R$ 3.147,18). O Dashboard antigo multiplicava pelo custo médio arredondado e mostrava R$ 3.147,20.
7. O Dashboard abre em "Desde o início" para mostrar os mesmos números de antes; os Relatórios abrem em "Este mês".

## 10. Integridade dos dados históricos
- **Produção hoje = backup = réplica:** as assinaturas de todas as tabelas, calculadas no Supabase com `verificar_integridade.sql`, são idênticas às da cópia local.
- **Migration aplicada na cópia:** assinaturas e totais **idênticos** aos de antes (faturamento R$ 22.018,83, lucro R$ 6.160,24, custo das vendas R$ 15.858,59, 61 unidades, custo do estoque R$ 3.147,18, compras recebidas R$ 20.043,56).
- **Reversão aplicada na cópia:** banco volta a ser idêntico ao original.
- Backup completo em `backup-supabase-2026-12-18/`: os dados de todas as tabelas em JSON (texto exato do banco, com MD5) e CSV, a estrutura completa, script de restauração e a cópia do código em produção.

## Como rodar a versão atualizada
```bash
cd C:\Users\torre\meu-estoque
npm install
npm run dev
```
Abra o endereço mostrado (normalmente http://localhost:5173). Até a migration ser aplicada, a versão local, que usa o banco real do `.env`, mostra as telas antigas normalmente. As telas novas (Contas a receber, Dashboard) mostram um aviso de que a estrutura ainda não existe no banco. Rodar localmente **não altera** nada no banco, a menos que você registre operações pelas telas.
