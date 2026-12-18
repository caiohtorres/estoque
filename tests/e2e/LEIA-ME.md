# Testes ponta a ponta (somente ambiente de teste)

- `fake-supabase.js`: servidor de teste que imita a API do Supabase (PostgREST + Auth) sobre um PostgreSQL **local**.
  Cada requisição roda como o papel `authenticated`, com RLS, igual à produção.
- `e2e_test.py`: roteiro Playwright com 76 verificações (Dashboard, Estoque, Vendas 1000 em 5x, Contas a receber,
  estorno, saldo de venda antiga, Compras, Produtos, Relatórios, celular, tablet e login).

Esses testes foram rodados contra uma **cópia** do banco (byte a byte igual à produção em 18/12/2026),
nunca contra o Supabase real. Para repetir, é preciso um PostgreSQL local com a cópia e a migration aplicada.
