import { it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { ApiClient, saveCredentials, loadCredentials, clearCredentials, Credentials, CliError } from '../src/index.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * visit-tenant-id 注入矩阵（v1.2 设计稿 §3.2 三纪律）：
 * 1. 仅带 Authorization 的请求注入；
 * 2. refresh() 永不注入；
 * 3. 未配置（undefined）不发送。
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

type MockResponse = { status: number; body: unknown }

function withFetch(
  impl: (url: string, init?: RequestInit) => Promise<MockResponse> | MockResponse
): { url: string; init?: RequestInit }[] {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const res = await impl(url, init)
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as unknown as Response
  }) as typeof fetch
  return calls
}

const header = (init: RequestInit | undefined, name: string): string | undefined =>
  (init?.headers as Record<string, string>)?.[name]

beforeAll(() => {
  envDir = mkdtempSync(join(tmpdir(), 'yudao-visit-'))
})
afterAll(() => {
  rmSync(envDir, { recursive: true, force: true })
  globalThis.fetch = realFetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  clearCredentials('local', credEnv())
})

it('已登录 + 配置 visit → 业务请求带 visit-tenant-id 头', async () => {
  saveCredentials(futureCreds(), credEnv())
  const calls = withFetch(() => ({ status: 200, body: { code: 0, data: { x: 1 }, msg: '' } }))
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 2,
    credEnv: credEnv()
  })
  await client.request('/t')
  expect(header(calls[0].init, 'visit-tenant-id')).toBe('2')
  expect(header(calls[0].init, 'tenant-id')).toBe('1')
  expect(header(calls[0].init, 'Authorization')).toBe('Bearer access-A')
})

it('skipAuth 请求（无 Authorization）→ 不带 visit-tenant-id 头', async () => {
  const calls = withFetch(() => ({ status: 200, body: { code: 0, data: 1, msg: '' } }))
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 2,
    credEnv: credEnv()
  })
  await client.request('/t', { skipAuth: true })
  expect(header(calls[0].init, 'Authorization')).toBeUndefined()
  expect(header(calls[0].init, 'visit-tenant-id')).toBeUndefined()
})

it('未配置 visitTenantId → 不发送头', async () => {
  saveCredentials(futureCreds(), credEnv())
  const calls = withFetch(() => ({ status: 200, body: { code: 0, data: { x: 1 }, msg: '' } }))
  const client = new ApiClient({ baseUrl: 'http://mock:1', apiUrl: '/admin-api', tenantId: 1, profile: 'local', credEnv: credEnv() })
  await client.request('/t')
  expect(header(calls[0].init, 'visit-tenant-id')).toBeUndefined()
})

it('401 触发 refresh：refresh 请求永不带 visit 头；刷新后的重放带 visit 头', async () => {
  saveCredentials(futureCreds('access-A', 'refresh-A'), credEnv())
  const calls = withFetch((url: string) => {
    if (url.includes('/system/auth/refresh-token')) {
      return {
        status: 200,
        body: { code: 0, data: { userId: 1, accessToken: 'access-B', refreshToken: 'refresh-B', expiresTime: Date.now() + 3_600_000 } }
      }
    }
    if (calls.length === 1) return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
    return { status: 200, body: { code: 0, data: 'replayed', msg: '' } }
  })
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 3,
    credEnv: credEnv()
  })
  const data = await client.request('/t')
  expect(data).toBe('replayed')
  const refreshCall = calls.find((c) => c.url.includes('/system/auth/refresh-token'))!
  expect(refreshCall).toBeTruthy()
  expect(header(refreshCall.init, 'visit-tenant-id')).toBeUndefined()
  expect(header(refreshCall.init, 'tenant-id')).toBe('1')
  // 重放（第 3 次调用）仍带 visit 头
  const replayCall = calls[calls.length - 1]
  expect(header(replayCall.init, 'Authorization')).toBe('Bearer access-B')
  expect(header(replayCall.init, 'visit-tenant-id')).toBe('3')
  // 凭据已更新
  const creds = loadCredentials('local', credEnv())
  expect(creds?.accessToken).toBe('access-B')
})

it('401 双重失败 → AUTH_SESSION_EXPIRED（visit 头不干扰清理逻辑）', async () => {
  saveCredentials(futureCreds(), credEnv())
  const calls = withFetch((url: string) => {
    if (url.includes('/system/auth/refresh-token')) {
      return {
        status: 200,
        body: { code: 0, data: { userId: 1, accessToken: 'access-B', refreshToken: 'refresh-B', expiresTime: Date.now() + 3_600_000 } }
      }
    }
    return { status: 200, body: { code: 401, data: null, msg: '访问令牌无效' } }
  })
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 2,
    credEnv: credEnv()
  })
  await expect(client.request('/t')).rejects.toMatchObject({ code: 'AUTH_SESSION_EXPIRED' })
  expect(loadCredentials('local', credEnv())).toBeNull()
  expect(calls.length).toBe(3)
})

it('refresh() 直接调用（非 401 路径）也不带 visit 头', async () => {
  saveCredentials(futureCreds(), credEnv())
  const calls = withFetch(() => ({
    status: 200,
    body: { code: 0, data: { userId: 1, accessToken: 'access-N', refreshToken: 'refresh-N', expiresTime: Date.now() + 3_600_000 } }
  }))
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 9,
    credEnv: credEnv()
  })
  const creds = await client.refresh()
  expect(creds.accessToken).toBe('access-N')
  expect(header(calls[0].init, 'visit-tenant-id')).toBeUndefined()
})

it('visit 头不影响业务错误分类（UPSTREAM_BUSINESS 照常抛出）', async () => {
  saveCredentials(futureCreds(), credEnv())
  withFetch(() => ({ status: 200, body: { code: 1002002000, data: null, msg: '套餐不存在' } }))
  const client = new ApiClient({
    baseUrl: 'http://mock:1',
    apiUrl: '/admin-api',
    tenantId: 1,
    profile: 'local',
    visitTenantId: 2,
    credEnv: credEnv()
  })
  await expect(client.request('/t')).rejects.toMatchObject({ code: 'UPSTREAM_BUSINESS' })
})

void CliError
