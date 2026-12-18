"""Teste ponta a ponta do app (build de teste) contra a réplica local. Nunca toca a produção."""
import json, re, sys, time, base64, os
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:8080'
USER = 'ab02b4f6-49cf-4e21-9dbb-db1456db6230'
OUT = '/home/claude/e2e/shots'
os.makedirs(OUT, exist_ok=True)
results, console_errors, failed_requests = [], [], []


def ok(nome, cond, detalhe=''):
    results.append((nome, bool(cond), detalhe))
    print(('OK    ' if cond else 'FALHA ') + nome + (f' — {detalhe}' if detalhe and not cond else ''))


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')


token = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64({'sub': USER, 'role': 'authenticated', 'exp': 4102444800, 'email': 'dono@teste.local'})}.x"
session = {'access_token': token, 'refresh_token': 'r', 'token_type': 'bearer', 'expires_in': 9999999, 'expires_at': 4102444800,
           'user': {'id': USER, 'email': 'dono@teste.local', 'aud': 'authenticated', 'role': 'authenticated', 'app_metadata': {}, 'user_metadata': {}}}


def money(s):
    return float(s.replace('R$', '').replace('\xa0', '').replace('.', '').replace(',', '.').strip())


def stat(page, titulo):
    card = page.locator('.stat-card', has=page.locator('span', has_text=re.compile(f'^{re.escape(titulo)}$'))).first
    return card.locator('strong').inner_text()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1366, 'height': 900}, locale='pt-BR', timezone_id='America/Sao_Paulo', accept_downloads=True)
    ctx.add_init_script(f"localStorage.setItem('sb-localhost-auth-token', JSON.stringify({json.dumps(session)}))")
    page = ctx.new_page()
    page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: console_errors.append(str(e)))
    page.on('response', lambda r: failed_requests.append(f'{r.status} {r.request.method} {r.url}') if r.status >= 400 else None)
    page.set_default_timeout(10000)

    # ---------------- Dashboard ----------------
    page.goto(BASE + '/')
    page.wait_for_selector('text=Vendas no período')
    ok('Dashboard: faturamento histórico = R$ 22.018,83', stat(page, 'Faturamento') == 'R$\xa022.018,83', stat(page, 'Faturamento'))
    ok('Dashboard: lucro histórico = R$ 6.160,24', stat(page, 'Lucro') == 'R$\xa06.160,24', stat(page, 'Lucro'))
    ok('Dashboard: investido em estoque = R$ 3.147,18', stat(page, 'Investido em estoque') == 'R$\xa03.147,18', stat(page, 'Investido em estoque'))
    ok('Dashboard: contas a receber começa em R$ 0,00', stat(page, 'Contas a receber') == 'R$\xa00,00')
    ok('Dashboard: recebido = faturamento (todas as vendas antigas à vista)', stat(page, 'Recebido no período') == 'R$\xa022.018,83', stat(page, 'Recebido no período'))
    ok('Dashboard: gráfico renderizado', page.locator('canvas').count() >= 1)
    ok('Dashboard: lista de mais vendidos preenchida', page.locator('.card:has-text("Mais vendidos") li').count() >= 1)
    page.get_by_role('button', name='Este mês').click()
    page.wait_for_timeout(800)
    fat_mes = money(stat(page, 'Faturamento'))
    ok('Dashboard: filtro "Este mês" muda o faturamento', 0 < fat_mes < 22018.83, str(fat_mes))
    page.screenshot(path=f'{OUT}/01_dashboard.png', full_page=True)

    # ---------------- Estoque ----------------
    page.goto(BASE + '/estoque')
    page.wait_for_selector('table.table tbody tr')
    ok('Estoque: unidades = 61', stat(page, 'Unidades em estoque') == '61', stat(page, 'Unidades em estoque'))
    ok('Estoque: investido = R$ 3.147,18', stat(page, 'Valor investido (custo)') == 'R$\xa03.147,18')
    ok('Estoque: potencial = R$ 6.144,80', stat(page, 'Valor potencial de venda') == 'R$\xa06.144,80')
    ok('Estoque: lucro potencial = R$ 2.997,62', stat(page, 'Lucro potencial estimado') == 'R$\xa02.997,62', stat(page, 'Lucro potencial estimado'))
    ok('Estoque: 31 sem estoque / 0 baixo', stat(page, 'Sem estoque / baixo') == '31 / 0', stat(page, 'Sem estoque / baixo'))
    ok('Estoque: paginação 25 por página', page.locator('table.table tbody tr').count() == 25)
    page.get_by_label('Disponibilidade').select_option('sem')
    ok('Estoque: filtro "Sem estoque" = 31 produtos', page.locator('.pagination .muted').inner_text().startswith('31 produto'))
    page.get_by_label('Disponibilidade').select_option('com')
    ok('Estoque: filtro "Com estoque" = 18 produtos', page.locator('.pagination .muted').inner_text().startswith('18 produto'))
    page.get_by_label('Ordenar').select_option('qtd_desc')
    qtds = [int(x) for x in page.locator('table.table tbody tr td:nth-child(2) strong').all_inner_texts()]
    ok('Estoque: ordenação por quantidade', qtds == sorted(qtds, reverse=True), str(qtds[:6]))
    primeiro = page.locator('table.table tbody tr td:first-child strong').first.inner_text()
    page.get_by_label('Buscar produto').fill(primeiro[:8])
    ok('Estoque: busca por nome encontra o produto', page.locator(f'table.table tbody tr:has-text("{primeiro}")').count() >= 1)
    page.locator('table.table tbody tr').first.click()
    page.wait_for_selector('.modal >> text=Unidades vendidas')
    ok('Estoque: detalhe do produto abre com histórico', page.locator('.modal table').count() == 1)
    page.locator('.modal .tabs button', has_text='Compras').click()
    ok('Estoque: aba de compras do produto', page.locator('.modal table tbody tr').count() >= 1)
    page.screenshot(path=f'{OUT}/02_estoque_detalhe.png')
    page.keyboard.press('Escape')
    page.get_by_label('Buscar produto').fill('')
    page.locator('.tabs button', has_text='Movimentações').click()
    ok('Estoque: aba de movimentações lista 143', page.locator('table.table tbody tr').count() == 143, str(page.locator('table.table tbody tr').count()))
    page.locator('.tabs button', has_text='Produtos').click()
    ok('Estoque: tela não gravou nada (somente leitura)', not [r for r in json.loads(page.request.get(BASE + '/__log').text()) if not (r['t'] == 'rpc' and r['fn'] == 'resumo_financeiro')])
    page.get_by_label('Disponibilidade').select_option('todos')
    page.get_by_label('Ordenar').select_option('nome')
    page.screenshot(path=f'{OUT}/03_estoque.png', full_page=True)

    # ---------------- Vendas: R$ 1.000 em 5x ----------------
    page.goto(BASE + '/vendas')
    page.wait_for_selector('table.table tbody tr')
    fat_antes = money(stat(page, 'Faturamento'))
    lucro_antes = money(stat(page, 'Lucro'))
    opcoes = [(o.get_attribute('value'), o.inner_text()) for o in page.locator('#v-produto option:not([disabled])').all()[1:]]
    produto_id, produto_nome = max(opcoes, key=lambda o: int(re.search(r'\((\d+) un\.\)', o[1]).group(1)))
    estoque_antes = int(re.search(r'\((\d+) un\.\)', produto_nome).group(1))
    page.fill('#v-cliente', 'Cliente Teste E2E')
    page.select_option('#v-produto', produto_id)
    page.fill('#v-qtd', '1')
    page.fill('#v-preco', '1000')
    page.select_option('#v-forma', 'Crediário')
    page.fill('#pf-qtd', '5')
    page.wait_for_selector('.preview-row')
    valores = page.locator('.preview-row strong').all_inner_texts()
    ok('Vendas: prévia mostra 5 parcelas de R$ 200,00', valores == ['R$\xa0200,00'] * 5, str(valores))
    page.screenshot(path=f'{OUT}/04_venda_crediario_form.png', full_page=True)
    page.get_by_role('button', name='Salvar venda').click()
    page.wait_for_selector('.toast:has-text("5x")')
    ok('Vendas: toast de sucesso', True)
    page.wait_for_timeout(800)
    ok('Vendas: faturamento +1000 exatamente', round(money(stat(page, 'Faturamento')) - fat_antes, 2) == 1000.0, str(money(stat(page, 'Faturamento')) - fat_antes))
    custo_un = float(json.loads(page.request.get(f'{BASE}/rest/v1/venda_itens?select=custo_unitario,vendas(cliente)&order=created_at.desc&limit=1').text())[0]['custo_unitario'])
    ok('Vendas: lucro somado uma única vez (1000 - custo)', round(money(stat(page, 'Lucro')) - lucro_antes, 2) == round(1000 - custo_un, 2))
    linha = page.locator('table.table tbody tr', has_text='Cliente Teste E2E').first
    ok('Vendas: linha mostra "Crediário" e "Em aberto R$ 1.000,00"', 'Crediário' in linha.inner_text() and 'Em aberto R$\xa01.000,00' in linha.inner_text(), linha.inner_text())
    novo_estoque = int(re.search(r'\((\d+) un\.\)', page.locator(f'#v-produto option[value="{produto_id}"]').inner_text()).group(1))
    ok('Vendas: estoque baixou 1 unidade', novo_estoque == estoque_antes - 1, f'{estoque_antes}->{novo_estoque}')

    # validações do formulário
    page.fill('#v-cliente', '')
    page.get_by_role('button', name='Salvar venda').click()
    ok('Vendas: valida cliente obrigatório', page.locator('.form-card .alert.error', has_text='Informe o cliente').count() == 1)
    page.fill('#v-cliente', 'X')
    page.select_option('#v-produto', produto_id)
    page.fill('#v-qtd', '999')
    page.get_by_role('button', name='Salvar venda').click()
    ok('Vendas: bloqueia quantidade acima do estoque', page.locator('.form-card .alert.error', has_text='Estoque insuficiente').count() == 1)
    page.fill('#v-qtd', '1')
    page.select_option('#v-forma', 'Crediário')
    page.fill('#v-preco', '100')
    page.fill('#v-entrada', '100')
    page.get_by_role('button', name='Salvar venda').click()
    ok('Vendas: entrada não pode ser >= total', page.locator('.form-card .alert.error', has_text='entrada').count() == 1)
    page.reload()

    # ---------------- Contas a receber ----------------
    page.goto(BASE + '/receber')
    page.wait_for_selector('table.table tbody tr')
    ok('Receber: total a receber = R$ 1.000,00', stat(page, 'Total a receber') == 'R$\xa01.000,00', stat(page, 'Total a receber'))
    ok('Receber: 5 parcelas em aberto', page.locator('table.table tbody tr').count() == 5)
    page.locator('table.table tbody tr').first.get_by_role('button', name='Receber').click()
    page.wait_for_selector('.modal')
    ok('Receber: valor sugerido = saldo da parcela (200)', page.input_value('#rc-valor') in ('200', '200.00'), page.input_value('#rc-valor'))
    page.screenshot(path=f'{OUT}/05_receber_modal.png')
    page.get_by_role('button', name='Confirmar recebimento').click()
    page.wait_for_selector('.toast:has-text("Recebimento")')
    page.wait_for_timeout(700)
    ok('Receber: saldo 800 após 1ª parcela', stat(page, 'Total a receber') == 'R$\xa0800,00', stat(page, 'Total a receber'))
    # pagamento parcial de 50 distribuído
    page.locator('table.table tbody tr').first.get_by_role('button', name='Receber').click()
    page.select_option('#rc-parcela', '')
    page.fill('#rc-valor', '50')
    page.select_option('#rc-forma', 'Dinheiro')
    ok('Receber: prévia mostra pagamento parcial', page.locator('.modal .preview-row', has_text='parcial').count() == 1)
    page.get_by_role('button', name='Confirmar recebimento').click()
    page.wait_for_selector('.toast:has-text("50,00")')
    page.wait_for_timeout(700)
    ok('Receber: saldo 750 após pagamento parcial', stat(page, 'Total a receber') == 'R$\xa0750,00')
    page.get_by_label('Filtrar situação').select_option('Parcialmente paga')
    ok('Receber: filtro "Parcialmente pagas" mostra 1', page.locator('table.table tbody tr').count() == 1)
    page.get_by_label('Filtrar situação').select_option('Paga')
    ok('Receber: filtro "Pagas" mostra 1', page.locator('table.table tbody tr').count() == 1)
    page.get_by_label('Filtrar situação').select_option('abertas')
    # valor acima do saldo
    page.locator('table.table tbody tr').first.get_by_role('button', name='Receber').click()
    page.fill('#rc-valor', '5000')
    page.get_by_role('button', name='Confirmar recebimento').click()
    ok('Receber: bloqueia valor acima do saldo', page.locator('.modal .alert.error', has_text='saldo').count() == 1)
    page.keyboard.press('Escape')
    # clientes + histórico + estorno
    page.locator('.tabs button', has_text='Clientes').click()
    linha = page.locator('table.table tbody tr', has_text='Cliente Teste E2E')
    ok('Receber: aba clientes mostra saldo 750', 'R$\xa0750,00' in linha.inner_text(), linha.inner_text())
    linha.get_by_role('button', name='Histórico').click()
    page.wait_for_selector('.modal >> text=Histórico de pagamentos')
    ok('Receber: histórico do cliente com 2 pagamentos', page.locator('.modal table').last.locator('tbody tr').count() == 2)
    page.screenshot(path=f'{OUT}/06_cliente_historico.png')
    page.keyboard.press('Escape')
    page.locator('.tabs button', has_text='Recebimentos').click()
    page.locator('table.table tbody tr', has_text='Dinheiro').get_by_role('button', name='Estornar').click()
    page.wait_for_selector('#motivo-confirm')
    ok('Receber: estorno exige motivo (botão desabilitado vazio)', page.locator('.modal-foot button', has_text='Estornar').is_disabled())
    page.fill('#motivo-confirm', 'teste de estorno')
    page.locator('.modal-foot button', has_text='Estornar').click()
    page.wait_for_selector('.toast:has-text("estornado")')
    page.wait_for_timeout(700)
    ok('Receber: estorno reabre saldo (800)', stat(page, 'Total a receber') == 'R$\xa0800,00', stat(page, 'Total a receber'))
    ok('Receber: estorno fica no histórico riscado', page.locator('table.table tbody tr.riscado').count() == 1)

    # saldo de venda antiga
    page.get_by_role('button', name='Saldo de venda antiga').click()
    page.fill('.modal .search input', 'Mizael')
    page.locator('.pick-item').first.click()
    page.fill('#sa-saldo', '50')
    page.fill('#pf-qtd', '2')
    ok('Saldo antigo: prévia 2 x R$ 25,00', page.locator('.modal .preview-row strong').all_inner_texts() == ['R$\xa025,00'] * 2)
    page.screenshot(path=f'{OUT}/07_saldo_antigo.png')
    page.get_by_role('button', name='Registrar saldo').click()
    page.wait_for_selector('.toast:has-text("Saldo")')
    page.wait_for_timeout(700)
    ok('Saldo antigo: total a receber = 850', stat(page, 'Total a receber') == 'R$\xa0850,00', stat(page, 'Total a receber'))
    page.screenshot(path=f'{OUT}/08_contas_receber.png', full_page=True)

    # ---------------- Dashboard reflete, sem duplicar ----------------
    page.goto(BASE + '/')
    page.wait_for_selector('text=Vendas no período')
    ok('Dashboard: faturamento = histórico + 1000 (sem duplicar recebimentos)', stat(page, 'Faturamento') == 'R$\xa023.018,83', stat(page, 'Faturamento'))
    ok('Dashboard: contas a receber = 850', stat(page, 'Contas a receber') == 'R$\xa0850,00')
    ok('Dashboard: recebido = 22.018,83 - 50 (saldo antigo) + 200 (parcela)', stat(page, 'Recebido no período') == 'R$\xa022.168,83', stat(page, 'Recebido no período'))

    # ---------------- Compras ----------------
    page.goto(BASE + '/compras')
    page.wait_for_selector('table.table tbody tr')
    page.select_option('#c-prod', produto_id)
    page.fill('#c-forn', 'Fornecedor E2E')
    page.fill('#c-qtd', '3')
    page.fill('#c-custo', '10,50')
    page.get_by_role('button', name='Salvar compra').click()
    page.wait_for_selector('.toast:has-text("Compra registrada")')
    linha = page.locator('table.table tbody tr', has_text='Fornecedor E2E').first
    linha.get_by_label('Status da compra').select_option('Recebido')
    page.wait_for_selector('.modal >> text=entram no estoque')
    ok('Compras: marcar como recebida pede confirmação', True)
    page.get_by_role('button', name='Marcar como recebida').click()
    page.wait_for_selector('.toast:has-text("Recebido")')
    linha = page.locator('table.table tbody tr', has_text='Fornecedor E2E').first
    linha.get_by_role('button', name='Cancelar compra').click()
    page.wait_for_selector('.modal >> text=saem do estoque')
    page.locator('.modal-foot button', has_text='Cancelar compra').click()
    page.wait_for_selector('.toast:has-text("Cancelada")')
    ok('Compras: cancelar compra recebida funciona (bug corrigido)', page.locator('table.table tbody tr.riscado', has_text='Fornecedor E2E').count() == 1)

    # ---------------- Produtos ----------------
    page.goto(BASE + '/produtos')
    page.wait_for_selector('table.table tbody tr')
    page.get_by_role('button', name='Novo produto').click()
    page.fill('#p-nome', 'Produto Teste E2E')
    page.fill('#p-venda', '99,90')
    page.get_by_role('button', name='Salvar produto').click()
    page.wait_for_selector('.toast:has-text("cadastrado")')
    linha = page.locator('table.table tbody tr', has_text='Produto Teste E2E')
    ok('Produtos: cadastro com estoque 0', linha.locator('.badge').last.inner_text() == '0')
    linha.get_by_role('button', name='Editar').click()
    page.fill('#p-venda', '120')
    page.get_by_role('button', name='Salvar produto').click()
    page.wait_for_selector('.toast:has-text("atualizado")')
    ok('Produtos: edição de preço', 'R$\xa0120,00' in page.locator('table.table tbody tr', has_text='Produto Teste E2E').inner_text())
    page.locator('table.table tbody tr', has_text='Produto Teste E2E').get_by_role('button', name='Desativar').click()
    page.locator('.modal-foot button', has_text='Desativar').click()
    page.wait_for_selector('.toast:has-text("desativado")')
    ok('Produtos: desativar (some da lista de ativos)', page.locator('table.table tbody tr', has_text='Produto Teste E2E').count() == 0)
    page.get_by_label('Status').select_option('inativos')
    ok('Produtos: aparece em inativos', page.locator('table.table tbody tr', has_text='Produto Teste E2E').count() == 1)

    # ---------------- Relatórios ----------------
    page.goto(BASE + '/relatorios')
    page.wait_for_selector('.stat-card')
    page.get_by_role('button', name='Desde o início').click()
    page.wait_for_timeout(800)
    ok('Relatórios: faturamento desde o início = 23.018,83', stat(page, 'Faturamento') == 'R$\xa023.018,83', stat(page, 'Faturamento'))
    with page.expect_download() as d:
        page.get_by_role('button', name='Exportar CSV').click()
    ok('Relatórios: exporta CSV de vendas', d.value.suggested_filename.startswith('relatorio-vendas'))
    page.locator('.tabs button', has_text='Financeiro').click()
    page.wait_for_timeout(300)
    ok('Relatórios: aba financeiro mostra a receber 850', stat(page, 'A receber (hoje)') == 'R$\xa0850,00')
    page.screenshot(path=f'{OUT}/09_relatorio_financeiro.png', full_page=True)
    page.locator('.tabs button', has_text='Estoque').click()
    ok('Relatórios: aba estoque', page.locator('text=Estoque por categoria').count() == 1)
    page.goto(BASE + '/metas')
    page.wait_for_selector('.page-title')
    ok('Metas: página continua abrindo', page.locator('h1', has_text='Metas').count() == 1)

    # ---------------- Celular ----------------
    mob = browser.new_context(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True, locale='pt-BR', timezone_id='America/Sao_Paulo')
    mob.add_init_script(f"localStorage.setItem('sb-localhost-auth-token', JSON.stringify({json.dumps(session)}))")
    m = mob.new_page()
    m.on('pageerror', lambda e: console_errors.append(str(e)))
    for rota, nome in [('/', 'dashboard'), ('/receber', 'receber'), ('/estoque', 'estoque'), ('/vendas', 'vendas'), ('/relatorios', 'relatorios'), ('/compras', 'compras'), ('/produtos', 'produtos')]:
        m.goto(BASE + rota)
        m.wait_for_selector('.page-title')
        m.wait_for_timeout(900)
        largura = m.evaluate('document.documentElement.scrollWidth')
        ok(f'Celular 375px: {nome} sem rolagem horizontal', largura <= 376, f'scrollWidth={largura}')
        m.screenshot(path=f'{OUT}/m_{nome}.png', full_page=True)
    m.goto(BASE + '/receber')
    m.wait_for_selector('table.table tbody tr')
    m.locator('table.table tbody tr').first.get_by_role('button', name='Receber').click()
    m.wait_for_selector('.modal')
    m.screenshot(path=f'{OUT}/m_receber_modal.png')
    m.keyboard.press('Escape')
    m.locator('.mobile-menu').click()
    ok('Celular: menu lateral abre', m.locator('.sidebar.open').count() == 1)
    m.screenshot(path=f'{OUT}/m_menu.png')
    tab = browser.new_context(viewport={'width': 768, 'height': 1024}, locale='pt-BR')
    tab.add_init_script(f"localStorage.setItem('sb-localhost-auth-token', JSON.stringify({json.dumps(session)}))")
    t = tab.new_page()
    for rota in ['/', '/estoque', '/receber']:
        t.goto(BASE + rota); t.wait_for_selector('.page-title'); t.wait_for_timeout(700)
        ok(f'Tablet 768px: {rota} sem rolagem horizontal', t.evaluate('document.documentElement.scrollWidth') <= 769)
    t.screenshot(path=f'{OUT}/t_receber.png', full_page=True)

    # ---------------- Login ----------------
    anon = browser.new_context().new_page()
    anon.goto(BASE + '/login')
    anon.wait_for_selector('.login-card')
    ok('Login: sem botão "Criar conta"', anon.locator('text=Criar conta').count() == 0)
    anon.goto(BASE + '/estoque')
    anon.wait_for_timeout(500)
    ok('Login: rota protegida redireciona sem sessão', anon.url.endswith('/login'))

    browser.close()

real_errors = [e for e in console_errors if 'Download' not in e]
ok('Console do navegador sem erros', not real_errors, '\n'.join(real_errors[:8]))
api_err = [r for r in failed_requests if '/rest/v1/' in r]
ok('Nenhuma requisição de API com erro inesperado', not api_err, '\n'.join(api_err[:8]))
print(f"\n{sum(1 for r in results if r[1])} passaram, {sum(1 for r in results if not r[1])} falharam")
