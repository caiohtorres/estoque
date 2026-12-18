// Servidor de TESTE que imita o subconjunto da API do Supabase (PostgREST + Auth) usado pelo app.
// Roda só na réplica local. Cada requisição executa como o papel "authenticated" com o
// JWT claim do usuário, então o RLS e as permissões são os mesmos da produção.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { Pool } = require('pg')

const PORT = Number(process.env.PORT || 8080)
const DIST = process.env.DIST
const USER_ID = process.env.USER_ID
const pool = new Pool({ host: '/tmp', port: 5433, user: 'postgres', database: process.env.DB })
pool.on('connect', (c) => c.query("set timezone = 'UTC'"))
const log = []

const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw Object.assign(new Error(`identificador inválido: ${s}`), { status: 400 })
  return `"${s}"`
}

// ---------- catálogo de FKs para "embedding" ----------
let fks = null
async function loadFks(client) {
  if (fks) return fks
  const r = await client.query(`
    select c.conrelid::regclass::text as src, a.attname as src_col, c.confrelid::regclass::text as dst, b.attname as dst_col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)
  fks = r.rows.map((x) => ({ ...x, src: x.src.replace('public.', ''), dst: x.dst.replace('public.', '') }))
  return fks
}

// ---------- parser do parâmetro select ----------
function splitTop(s) {
  const out = []; let depth = 0; let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
function parseSelect(s) {
  return splitTop(s || '*').map((item) => {
    const m = item.match(/^(?:(\w+):)?(\w+)\((.*)\)$/s)
    if (m) return { embed: m[2], alias: m[1] || m[2], children: parseSelect(m[3]) }
    return { col: item }
  })
}
let aliasN = 0
function rowJson(table, alias, items) {
  const cols = items.filter((i) => i.col)
  let base = cols.some((c) => c.col === '*')
    ? `to_jsonb(${alias})`
    : `jsonb_build_object(${cols.map((c) => `'${c.col}', ${alias}.${ident(c.col)}`).join(', ') || ''})`
  for (const e of items.filter((i) => i.embed)) {
    const a2 = `t${++aliasN}`
    const many2one = fks.find((f) => f.src === table && f.dst === e.embed)
    const one2many = fks.find((f) => f.src === e.embed && f.dst === table)
    let sub
    if (many2one) sub = `(select ${rowJson(e.embed, a2, e.children)} from public.${ident(e.embed)} ${a2} where ${a2}.${ident(many2one.dst_col)} = ${alias}.${ident(many2one.src_col)})`
    else if (one2many) sub = `(select coalesce(jsonb_agg(${rowJson(e.embed, a2, e.children)}), '[]'::jsonb) from public.${ident(e.embed)} ${a2} where ${a2}.${ident(one2many.src_col)} = ${alias}.${ident(one2many.dst_col)})`
    else throw Object.assign(new Error(`sem relação entre ${table} e ${e.embed}`), { status: 400 })
    base = `${base} || jsonb_build_object('${e.alias}', ${sub})`
  }
  return base
}

function parseFilters(params, values) {
  const where = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(k)) continue
    const m = v.match(/^(eq|neq|gt|gte|lt|lte)\.(.*)$/)
    if (!m) throw Object.assign(new Error(`filtro não suportado no servidor de teste: ${k}=${v}`), { status: 400 })
    const op = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[m[1]]
    values.push(m[2])
    where.push(`${ident(k)}::text ${op} $${values.length}`)
  }
  return where
}

async function withUser(fn) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query('set local role authenticated')
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USER_ID, role: 'authenticated' })])
    await loadFks(client)
    const r = await fn(client)
    await client.query('commit')
    return r
  } catch (e) {
    await client.query('rollback').catch(() => {})
    throw e
  } finally { client.release() }
}

async function handleRest(req, res, url, body) {
  const parts = url.pathname.replace('/rest/v1/', '').split('/')
  if (parts[0] === 'rpc') {
    const fn = parts[1]
    const args = body ? JSON.parse(body) : {}
    const keys = Object.keys(args)
    const r = await withUser((c) => c.query(
      `select to_jsonb(public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})) as r`,
      keys.map((k) => (Array.isArray(args[k]) ? `{${args[k].join(',')}}` : args[k])),
    ))
    const val = r.rows[0]?.r
    log.push({ t: 'rpc', fn, args })
    if (val === null || val === undefined) { res.writeHead(204); return res.end() }
    return json(res, 200, val)
  }
  const table = parts[0]
  const params = [...url.searchParams]
  const values = []
  const where = parseFilters(params, values)
  if (req.method === 'GET') {
    aliasN = 0
    const items = parseSelect(url.searchParams.get('select'))
    const order = (url.searchParams.get('order') || '').split(',').filter(Boolean).map((o) => {
      const [col, dir] = o.split('.')
      return `t0.${ident(col)} ${dir === 'desc' ? 'desc' : 'asc'} nulls last`
    })
    const limit = url.searchParams.get('limit'); const offset = url.searchParams.get('offset')
    const sql = `select coalesce(jsonb_agg(x.j order by x.n), '[]'::jsonb) as r from (
      select ${rowJson(table, 't0', items)} as j, row_number() over (${order.length ? `order by ${order.join(', ')}` : ''}) as n
      from public.${ident(table)} t0 ${where.length ? `where ${where.map((w) => `t0.${w}`).join(' and ')}` : ''}
      ${order.length ? `order by ${order.join(', ')}` : ''} ${limit ? `limit ${Number(limit)}` : ''} ${offset ? `offset ${Number(offset)}` : ''}) x`
    const r = await withUser((c) => c.query(sql, values))
    return json(res, 200, r.rows[0].r)
  }
  if (req.method === 'POST') {
    const rows = [].concat(JSON.parse(body))
    await withUser(async (c) => {
      for (const row of rows) {
        const ks = Object.keys(row)
        await c.query(`insert into public.${ident(table)} (${ks.map(ident).join(', ')}) values (${ks.map((_, i) => `$${i + 1}`).join(', ')})`, ks.map((k) => row[k]))
      }
    })
    log.push({ t: 'insert', table, rows })
    res.writeHead(201); return res.end()
  }
  if (req.method === 'PATCH') {
    const row = JSON.parse(body)
    const ks = Object.keys(row)
    const vals = ks.map((k) => row[k])
    const w = parseFilters(params, vals)
    await withUser((c) => c.query(`update public.${ident(table)} set ${ks.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')} where ${w.join(' and ') || 'false'}`, vals))
    log.push({ t: 'update', table, row })
    res.writeHead(204); return res.end()
  }
  if (req.method === 'DELETE') {
    await withUser((c) => c.query(`delete from public.${ident(table)} where ${where.join(' and ') || 'false'}`, values))
    res.writeHead(204); return res.end()
  }
  return json(res, 405, { message: 'método não suportado' })
}

function json(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
  res.end(JSON.stringify(obj))
}

const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' }

pool.connect().then(async (c) => { await loadFks(c); c.release() })

http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', async () => {
    const url = new URL(req.url, `http://${req.headers.host}`)
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); return res.end() }
      if (url.pathname === '/__log') return json(res, 200, log)
      if (url.pathname.startsWith('/auth/v1/user')) return json(res, 200, { id: USER_ID, email: 'dono@teste.local', aud: 'authenticated', role: 'authenticated' })
      if (url.pathname.startsWith('/auth/v1/logout')) { res.writeHead(204); return res.end() }
      if (url.pathname.startsWith('/rest/v1/')) return await handleRest(req, res, url, body)
      // arquivos estáticos do app (SPA)
      let file = path.join(DIST, url.pathname)
      if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
      res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' })
      fs.createReadStream(file).pipe(res)
    } catch (e) {
      json(res, e.status || 400, { code: e.code || 'PGRST', message: e.message, details: e.detail || null, hint: e.hint || null })
    }
  })
}).listen(PORT, () => console.log(`fake supabase em http://localhost:${PORT} (db=${process.env.DB})`))
