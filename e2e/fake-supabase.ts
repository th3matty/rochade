import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request, Route } from '@playwright/test'

/**
 * A stand-in for the Supabase project in browser tests: the requests the app sends to
 * `SUPABASE_URL` are answered from tables kept in memory, so no test needs an account or a
 * network. It knows the part of the REST interface the app uses (filters, order, paging, counts,
 * insert, upsert, update, delete) and answers anything else with an error that says what is
 * missing; such requests are also listed in `unhandled`, which fails the test.
 *
 * It does not know row-level security: every row is visible. Who may see what is the business of
 * the migrations and cannot be tested here.
 */

/** The address the test build is given as its Supabase project. Nothing listens there. */
export const SUPABASE_URL = 'http://localhost:9'
export const SUPABASE_KEY = 'e2e-publishable-key'

export const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'player@example.test' }

/** The key under which the Supabase client keeps its session, derived from the host name. */
export const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`

export type Row = Record<string, unknown>

/** A session as the Supabase client stores it, valid for the next hour. */
export function session(): Row {
  const now = Math.floor(Date.now() / 1000)
  return {
    access_token: 'e2e-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'e2e-refresh-token',
    user: {
      id: USER.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: USER.email,
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00.000Z',
    },
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS',
  'access-control-expose-headers': 'content-range',
}

/** Query parameters that are not filters on a column. */
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

class Unsupported extends Error {}

export class FakeSupabase {
  private readonly tables = new Map<string, Row[]>()
  /** Requests the stand-in could not answer, as "METHOD url: reason". */
  readonly unhandled: string[] = []

  /** The rows of a table as they stand; a test reads them to see what the app wrote. */
  rows(table: string): Row[] {
    let rows = this.tables.get(table)
    if (!rows) {
      rows = []
      this.tables.set(table, rows)
    }
    return rows
  }

  /** Adds rows; `id`, `user_id` and `created_at` are filled in where a row leaves them out. */
  seed(table: string, rows: Row[]): Row[] {
    const added = rows.map((row) => this.complete(row))
    this.rows(table).push(...added)
    return added
  }

  /** Answers every request of the context to the Supabase address. */
  async attach(context: BrowserContext): Promise<void> {
    await context.route(`${SUPABASE_URL}/**`, (route) => this.answer(route))
  }

  private complete(row: Row): Row {
    return { id: randomUUID(), user_id: USER.id, created_at: new Date().toISOString(), ...row }
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    try {
      if (url.pathname.startsWith('/rest/v1/')) return await this.rest(route, request, url)
      if (url.pathname === '/auth/v1/token') return await json(route, 200, session())
      if (url.pathname === '/auth/v1/user') return await json(route, 200, session().user)
      if (url.pathname === '/auth/v1/logout') return await route.fulfill({ status: 204, headers: CORS })
      throw new Unsupported('no answer for this path')
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error
      this.unhandled.push(`${request.method()} ${request.url()}: ${error.message}`)
      return json(route, 400, { code: 'E2E', message: `The Supabase stand-in cannot answer this: ${error.message}`, details: null, hint: null })
    }
  }

  private async rest(route: Route, request: Request, url: URL): Promise<void> {
    const table = decodeURIComponent(url.pathname.slice('/rest/v1/'.length))
    if (table.includes('/')) throw new Unsupported('only tables are known, no functions')
    const method = request.method()
    const prefer = request.headers().prefer ?? ''
    const single = (request.headers().accept ?? '').includes('application/vnd.pgrst.object+json')
    const matches = filter(url.searchParams)
    const columns = projection(url.searchParams.get('select'))
    const all = this.rows(table)

    const reply = (rows: Row[], status: number, range?: string) => {
      const headers: Record<string, string> = range ? { 'content-range': range } : {}
      if (method === 'HEAD') return route.fulfill({ status, headers: { ...CORS, ...headers } })
      if (!single) return json(route, status, rows.map(columns), headers)
      if (rows.length !== 1) {
        return json(route, 406, { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: `The result contains ${rows.length} rows`, hint: null })
      }
      return json(route, status, columns(rows[0]), headers)
    }
    /** What a write answers: the rows when they were asked for, otherwise nothing. */
    const written = (rows: Row[], status: number) =>
      prefer.includes('return=representation') ? reply(rows, status) : route.fulfill({ status: status === 200 ? 204 : status, headers: CORS })

    if (method === 'GET' || method === 'HEAD') {
      const found = sort(all.filter(matches), url.searchParams.get('order'))
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : found.length
      const page = found.slice(offset, offset + limit)
      const total = prefer.includes('count=') ? String(found.length) : '*'
      const span = page.length > 0 ? `${offset}-${offset + page.length - 1}` : '*'
      return reply(page, 200, `${span}/${total}`)
    }

    if (method === 'POST') {
      const body: unknown = request.postDataJSON()
      const incoming = (Array.isArray(body) ? body : [body]) as Row[]
      const keys = (url.searchParams.get('on_conflict') ?? 'id').split(',')
      const merge = prefer.includes('resolution=merge-duplicates')
      const ignore = prefer.includes('resolution=ignore-duplicates')
      const result: Row[] = []
      for (const row of incoming) {
        const next = this.complete(row)
        const present = merge || ignore ? all.find((old) => keys.every((key) => same(old[key], next[key]))) : undefined
        if (!present) {
          all.push(next)
          result.push(next)
        } else if (merge) {
          Object.assign(present, row)
          result.push(present)
        }
      }
      return written(result, 201)
    }

    if (method === 'PATCH') {
      const patch = request.postDataJSON() as Row
      const hit = all.filter(matches)
      for (const row of hit) Object.assign(row, patch)
      return written(hit, 200)
    }

    if (method === 'DELETE') {
      const hit = all.filter(matches)
      this.tables.set(table, all.filter((row) => !hit.includes(row)))
      return written(hit, 200)
    }

    throw new Unsupported(`method ${method}`)
  }
}

function json(route: Route, status: number, body: unknown, headers: Record<string, string> = {}): Promise<void> {
  return route.fulfill({ status, headers: { ...CORS, ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

const same = (a: unknown, b: unknown) => String(a) === String(b)

/** Numbers compare as numbers; everything else as text, which orders ISO dates correctly. */
function compare(a: unknown, b: unknown): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1
  if (b === null || b === undefined) return -1
  const [x, y] = [Number(a), Number(b)]
  if (typeof a !== 'boolean' && typeof b !== 'boolean' && !Number.isNaN(x) && !Number.isNaN(y) && a !== '' && b !== '') return x - y
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

/** `id, title` picks columns, `*` or nothing picks all. Related tables in a select are not known. */
function projection(select: string | null): (row: Row) => Row {
  if (!select || select.trim() === '*') return (row) => row
  if (/[(:]/.test(select)) throw new Unsupported(`select "${select}" (related tables and renamed columns are not known)`)
  const columns = select.split(',').map((column) => column.trim())
  return (row) => Object.fromEntries(columns.map((column) => [column, row[column] ?? null]))
}

function sort(rows: Row[], order: string | null): Row[] {
  if (!order) return rows
  const keys = order.split(',').map((part) => {
    const [column, direction] = part.split('.')
    return { column, sign: direction === 'desc' ? -1 : 1 }
  })
  return [...rows].sort((a, b) => {
    for (const { column, sign } of keys) {
      const result = compare(a[column], b[column])
      if (result !== 0) return result * sign
    }
    return 0
  })
}

/** Turns the filters of a request (`due=lte.2026-…`, `kind=eq.game`, `id=in.(a,b)`) into a test for one row. */
function filter(params: URLSearchParams): (row: Row) => boolean {
  const tests: ((row: Row) => boolean)[] = []
  for (const [column, expression] of params) {
    if (RESERVED.has(column)) continue
    const negated = expression.startsWith('not.')
    const rest = negated ? expression.slice(4) : expression
    const dot = rest.indexOf('.')
    const operator = rest.slice(0, dot)
    const value = rest.slice(dot + 1)
    const test = operatorTest(column, operator, value)
    tests.push(negated ? (row) => !test(row) : test)
  }
  return (row) => tests.every((test) => test(row))
}

function operatorTest(column: string, operator: string, value: string): (row: Row) => boolean {
  switch (operator) {
    case 'eq':
      return (row) => same(row[column], value)
    case 'neq':
      return (row) => !same(row[column], value)
    case 'lt':
      return (row) => row[column] != null && compare(row[column], value) < 0
    case 'lte':
      return (row) => row[column] != null && compare(row[column], value) <= 0
    case 'gt':
      return (row) => row[column] != null && compare(row[column], value) > 0
    case 'gte':
      return (row) => row[column] != null && compare(row[column], value) >= 0
    case 'is':
      return (row) => (value === 'null' ? row[column] == null : String(row[column]) === value)
    case 'in': {
      const values = value.slice(1, -1).split(',').map((item) => item.replace(/^"(.*)"$/, '$1'))
      return (row) => values.some((item) => same(row[column], item))
    }
    default:
      throw new Unsupported(`filter "${column}=${operator}.${value}"`)
  }
}
