import { it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { ApiClient, createAuthApi, saveCredentials, loadCredentials, clearCredentials, Credentials, CliError } from '../src/index.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * HTTP 会话层单测（DESIGN.md §8）：mock globalThis.fetch，验证
 * 401 单次刷新重放 / 失败清凭据 / 临近过期预刷新 / 业务错误分类 / 网络错误。
 */
const realFetch = globalThis.fetch
let envDir = ''

const credEnv = () => ({ XDG_CONFIG_HOME: envDir })

const futureCreds = (access = 'access-A', refresh = 'refresh-A', ttlMs = 3_600_000): Credentials => ({
  profile: 'local',
  baseUrl: 'http://mock:1',
  tenantId: 1,
  accessToken: access,
  refreshToken: refresh,
  expiresTime: Date.now() + ttlMs,
  userId: 1,
  username: 'admin',
  savedAt: Date.now()
})

const makeClient = () =>
  new ApiClient({ baseUrl: 'http://mock:1', apiUrl: '/admin-api', tenantId: 1, profile: 'local', credEnv: credEnv() })

type MockResponse = { status: number; body: unknown }

/** 替换 globalThis.fetch，记录每次调用的 url 与 init；impl 决定响应 */
function withFetch(impl: (url: string, init?: RequestInit) => Promise<MockResponse> | MockResponse): { url: string; init?: RequestInit }[] {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const res = await impl(url, init)
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as unknown as Response
  }) as typeof fetch
  return calls
}

const bearer = (init?: RequestInit) => (init?.headers as Record<string, string>)?.Authorization
const tenantHeader = (init?: RequestInit) => (init?.headers as Record<string, string>)?.['tenant-id']

beforeAll(() => {
  envDir = mkdtempSync(join(tmpdir(), 'yudao-http-'))
})
afterAll(() => {
  rmSync(envDir, { recursive: true, force: true })
  globalThis.fetch = realFetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

it('成功请求：透传 data，带 tenant-id 与 Bearer 头', async () => {
  saveCredentials(futureCreds(), credEnv())
  const calls = withFetch(() => ({ status: 200, body: { code: 0, data: { x: 1 }, msg: '' } }))
  const data = await makeClient().request<{ x: number }>('/t')
  expect(data).toEqual({ x: 1 })
  expect(tenantHeader(calls[0].init)).toBe('1')
  expect(bearer(calls[0].init)).toBe('Bearer access-A')
})

it('业务 code=401 → 自动刷新 → 重放成功，凭据文件更新为新 token', async () => {
  saveCredentials(futureCreds('access-A', 'refresh-A'), credEnv())
  const calls = withFetch((url) => {
    if (url.includes('/system/auth/refresh-token')) {
      return {
        status: 200,
        body: { code: 0, data: { userId: 1, accessToken: 'access-B', refreshToken: 'refresh-B', expiresTime: Date.now() + 3_600_000 } }
      }
    }
    // 第一次业务请求 401；刷新后的重放成功
    if (calls.length === 1) return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
    return { status: 200, body: { code: 0, data: 'replayed', msg: '' } }
  })
  const data = await makeClient().request('/t')
  expect(data).toBe('replayed')
  expect(calls).toHaveLength(3)
  expect(calls[0].url).toContain('/t')
  expect(calls[1].url).toContain('refresh-token?refreshToken=refresh-A')
  expect(calls[2].url).toContain('/t')
  expect(bearer(calls[2].init)).toBe('Bearer access-B')
  // 凭据文件已持久化新 token 对
  const saved = loadCredentials('local', credEnv())!
  expect(saved.accessToken).toBe('access-B')
  expect(saved.refreshToken).toBe('refresh-B')
})

it('刷新失败 → AUTH_SESSION_EXPIRED 且清除本地凭据', async () => {
  saveCredentials(futureCreds(), credEnv())
  withFetch((url) => {
    if (url.includes('/system/auth/refresh-token')) return { status: 200, body: { code: 401, data: null, msg: '刷新令牌已过期' } }
    return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
  })
  try {
    await makeClient().request('/t')
    expect.unreachable()
  } catch (e) {
    const err = e as CliError
    expect(err.code).toBe('AUTH_SESSION_EXPIRED')
    expect(err.exitCode).toBe(4)
  }
  expect(loadCredentials('local', credEnv())).toBeNull()
})

it('重放后仍 401 → 清凭据并 AUTH_SESSION_EXPIRED', async () => {
  saveCredentials(futureCreds(), credEnv())
  withFetch((url) => {
    if (url.includes('/system/auth/refresh-token')) {
      return {
        status: 200,
        body: { code: 0, data: { userId: 1, accessToken: 'access-B', refreshToken: 'refresh-B', expiresTime: Date.now() + 3_600_000 } }
      }
    }
    // 业务请求恒 401（刷新成功但重放仍被拒）
    return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
  })
  await expect(makeClient().request('/t')).rejects.toMatchObject({ code: 'AUTH_SESSION_EXPIRED' })
  expect(loadCredentials('local', credEnv())).toBeNull()
})

it('临近过期（≤120s）→ 请求前先刷新，免一次 401 往返', async () => {
  saveCredentials(futureCreds('access-old', 'refresh-old', 60_000), credEnv())
  const calls = withFetch((url) => {
    if (url.includes('/system/auth/refresh-token')) {
      return {
        status: 200,
        body: { code: 0, data: { userId: 1, accessToken: 'access-new', refreshToken: 'refresh-new', expiresTime: Date.now() + 3_600_000 } }
      }
    }
    return { status: 200, body: { code: 0, data: 'ok', msg: '' } }
  })
  const data = await makeClient().request('/t')
  expect(data).toBe('ok')
  expect(calls).toHaveLength(2)
  expect(calls[0].url).toContain('refresh-token')
  expect(bearer(calls[1].init)).toBe('Bearer access-new')
})

it('无凭据且需鉴权 → AUTH_NO_CREDENTIAL（exit 4，不发起请求）', async () => {
  clearCredentials('local', credEnv())
  let fetched = 0
  withFetch(() => {
    fetched++
    return { status: 200, body: { code: 0, data: 'ok' } }
  })
  await expect(makeClient().request('/t')).rejects.toMatchObject({ code: 'AUTH_NO_CREDENTIAL' })
  expect(fetched).toBe(0)
})

it('skipAuth（login/refresh 白名单）：无凭据也能请求且不带 Authorization', async () => {
  const calls = withFetch(() => ({ status: 200, body: { code: 0, data: { ok: 1 }, msg: '' } }))
  const data = await makeClient().request('/system/auth/login', { method: 'POST', skipAuth: true, body: {} })
  expect(data).toEqual({ ok: 1 })
  expect(bearer(calls[0].init)).toBeUndefined()
  expect(tenantHeader(calls[0].init)).toBe('1')
})

it('业务错误 code=400 → UPSTREAM_BUSINESS（exit 5），message 含后端 msg', async () => {
  saveCredentials(futureCreds(), credEnv())
  withFetch(() => ({ status: 200, body: { code: 400, data: null, msg: '请求参数不正确' } }))
  try {
    await makeClient().request('/t')
    expect.unreachable()
  } catch (e) {
    const err = e as CliError
    expect(err.code).toBe('UPSTREAM_BUSINESS')
    expect(err.exitCode).toBe(5)
    expect(err.message).toContain('请求参数不正确')
  }
})

it('网络异常 → NETWORK_ERROR（retryable=true，exit 5）', async () => {
  saveCredentials(futureCreds(), credEnv())
  withFetch(() => {
    throw new TypeError('fetch failed')
  })
  try {
    await makeClient().request('/t')
    expect.unreachable()
  } catch (e) {
    const err = e as CliError
    expect(err.code).toBe('NETWORK_ERROR')
    expect(err.retryable).toBe(true)
  }
})

it('响应非 JSON → NETWORK_ERROR', async () => {
  saveCredentials(futureCreds(), credEnv())
  globalThis.fetch = (async () =>
    ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('not json')
      }
    }) as unknown as Response) as typeof fetch
  await expect(makeClient().request('/t')).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
})

// ---------- --token 注入登录（loginWithToken）----------

it('loginWithToken：用注入 token 验证 get-permission-info 并补全用户信息，tokenOnly 凭据落盘', async () => {
  clearCredentials('local', credEnv())
  const calls = withFetch(() => ({
    status: 200,
    body: { code: 0, data: { user: { id: 1, username: 'admin', nickname: '芋道' }, roles: ['super_admin'], permissions: [] }, msg: '' }
  }))
  const result = await createAuthApi(makeClient()).loginWithToken('injected-token')
  // 单次请求直达（远期 expiresTime 不触发预刷新），带注入 token 的 Bearer 头
  expect(calls).toHaveLength(1)
  expect(calls[0].url).toContain('/system/auth/get-permission-info')
  expect(bearer(calls[0].init)).toBe('Bearer injected-token')
  expect(result.credentials.userId).toBe(1)
  expect(result.credentials.username).toBe('admin')
  expect(result.credentials.tokenOnly).toBe(true)
  expect(result.credentials.refreshToken).toBe('')
  const saved = loadCredentials('local', credEnv())!
  expect(saved.accessToken).toBe('injected-token')
  expect(saved.tokenOnly).toBe(true)
})

it('loginWithToken 注入 token 无效（401 且无 refreshToken 可刷）→ 清凭据并 AUTH_SESSION_EXPIRED', async () => {
  clearCredentials('local', credEnv())
  withFetch((url) => {
    if (url.includes('/system/auth/refresh-token')) return { status: 200, body: { code: 401, data: null, msg: '刷新令牌已过期' } }
    return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
  })
  await expect(createAuthApi(makeClient()).loginWithToken('bad-token')).rejects.toMatchObject({ code: 'AUTH_SESSION_EXPIRED' })
  expect(loadCredentials('local', credEnv())).toBeNull()
})
