import { CliError } from '../errors.js'
import { loadCredentials, saveCredentials, clearCredentials, Credentials } from '../session/credentials.js'

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  params?: Record<string, string | number | boolean | undefined>
  body?: unknown
  /** 免 token（login/refresh-token 白名单） */
  skipAuth?: boolean
  timeoutMs?: number
}

/** 后端统一响应包裹 {code, data, msg} */
export interface ApiEnvelope<T = unknown> {
  code: number
  data: T
  msg: string
}

export type SessionHooks = {
  /** token 自动刷新成功（stderr 提示用） */
  onRefreshed?: (msg: string) => void
}

/**
 * 绑定一个 profile 的 API 客户端（DESIGN.md §8）：
 * 请求前过期预判（≤120s 先刷新）→ 401 单次刷新重放 → 二次 401 清凭据引导重登。
 */
export class ApiClient {
  readonly baseUrl: string
  readonly apiUrl: string
  readonly tenantId: number
  readonly timeoutMs: number
  /** 跨租户访问头 visit-tenant-id（undefined = 不发送；v1.2 设计稿 §8） */
  readonly visitTenantId?: number
  private readonly profile: string
  private readonly credEnv: Parameters<typeof loadCredentials>[1]
  private readonly hooks: SessionHooks
  private readonly log: (msg: string) => void

  constructor(opts: {
    baseUrl: string
    apiUrl: string
    tenantId: number
    profile: string
    timeoutMs?: number
    /** 跨租户访问头：仅对带 Authorization 的请求注入（resolveConfig 已把 0 归一为 undefined） */
    visitTenantId?: number
    /** 凭据目录环境（测试注入用） */
    credEnv?: Parameters<typeof loadCredentials>[1]
    hooks?: SessionHooks
    log?: (msg: string) => void
  }) {
    this.baseUrl = opts.baseUrl
    this.apiUrl = opts.apiUrl
    this.tenantId = opts.tenantId
    this.timeoutMs = opts.timeoutMs ?? 15000
    this.visitTenantId = opts.visitTenantId
    this.profile = opts.profile
    this.credEnv = opts.credEnv
    this.hooks = opts.hooks ?? {}
    this.log = opts.log ?? (() => {})
  }

  get fullBaseUrl(): string {
    return `${this.baseUrl}${this.apiUrl}`
  }

  async request<T>(path: string, options: HttpRequestOptions = {}): Promise<T> {
    const retried = await this.withSession(options)
    const res = await this.doRequest<T>(path, options, retried)
    if (res.code === 401 && !options.skipAuth) {
      // 单次刷新重放（DESIGN.md §8.3）
      this.log('访问令牌无效或过期，尝试自动刷新…')
      const creds = await this.refresh()
      const replay = await this.doRequest<T>(path, options, { accessToken: creds.accessToken })
      if (replay.code === 401) {
        clearCredentials(this.profile, this.credEnv)
        throw new CliError('AUTH_SESSION_EXPIRED', '会话已过期且自动刷新后仍被拒绝（已清除本地凭据）')
      }
      return this.unwrap(replay)
    }
    return this.unwrap(res)
  }

  private unwrap<T>(res: ApiEnvelope<T>): T {
    if (res.code === 0 || res.code === 200) return res.data
    throw new CliError('UPSTREAM_BUSINESS', `后端业务错误: ${res.msg || '(无消息)'}`, { code: res.code, msg: res.msg || '(无消息)' })
  }

  private async withSession(options: HttpRequestOptions): Promise<{ accessToken?: string }> {
    if (options.skipAuth) return {}
    const creds = loadCredentials(this.profile, this.credEnv)
    if (!creds) throw new CliError('AUTH_NO_CREDENTIAL', '未找到登录凭据，请先登录')
    // 过期预判：剩余 ≤ 120s 先刷新（DESIGN.md §8.2）
    if (creds.expiresTime - Date.now() <= 120_000) {
      this.log('访问令牌临近过期，已自动刷新')
      const refreshed = await this.refresh()
      return { accessToken: refreshed.accessToken }
    }
    return { accessToken: creds.accessToken }
  }

  /** 刷新并持久化新 token 对（返回最新凭据） */
  async refresh(): Promise<Credentials> {
    const creds = loadCredentials(this.profile, this.credEnv)
    if (!creds) throw new CliError('AUTH_NO_CREDENTIAL', '未找到登录凭据，请先登录')
    const url = `${this.fullBaseUrl}/system/auth/refresh-token?refreshToken=${encodeURIComponent(creds.refreshToken)}`
    let res: Response
    try {
      res = await fetch(url, {
        method: 'POST',
        // 纪律：refresh 永不携带 visit-tenant-id（v1.2 设计稿 §3.2）——后端拦截器排除 /system/auth/**，
        // refresh 始终按登录租户（tenant-id）执行；此处 headers 手工构造，勿在重构时并入 doRequest。
        headers: { 'tenant-id': String(this.tenantId) },
        signal: AbortSignal.timeout(15000)
      })
    } catch (e) {
      throw new CliError('NETWORK_ERROR', `刷新令牌时无法连接 ${this.fullBaseUrl}: ${(e as Error).message}`, { baseUrl: this.fullBaseUrl })
    }
    let body: ApiEnvelope<Credentials & { userId: number }>
    try {
      body = (await res.json()) as ApiEnvelope<Credentials & { userId: number }>
    } catch {
      throw new CliError('NETWORK_ERROR', `刷新令牌响应不是 JSON（HTTP ${res.status}）`, { baseUrl: this.fullBaseUrl })
    }
    if (body.code !== 0 && body.code !== 200) {
      clearCredentials(this.profile, this.credEnv)
      throw new CliError('AUTH_SESSION_EXPIRED', `刷新令牌失败: ${body.msg || '(无消息)'}（已清除本地凭据）`)
    }
    const next: Credentials = {
      ...creds,
      accessToken: body.data.accessToken,
      refreshToken: body.data.refreshToken,
      expiresTime: body.data.expiresTime,
      savedAt: Date.now()
    }
    saveCredentials(next, this.credEnv)
    this.hooks.onRefreshed?.('访问令牌已自动刷新')
    return next
  }

  private async doRequest<T>(path: string, options: HttpRequestOptions, session: { accessToken?: string }): Promise<ApiEnvelope<T>> {
    const url = new URL(`${this.fullBaseUrl}${path}`)
    for (const [k, v] of Object.entries(options.params ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v))
    }
    const headers: Record<string, string> = {
      'tenant-id': String(this.tenantId),
      'Content-Type': 'application/json'
    }
    if (session.accessToken) headers['Authorization'] = `Bearer ${session.accessToken}`
    // visit-tenant-id 三纪律（v1.2 设计稿 §3.2）：仅带 Authorization 的请求注入，
    // 对齐前端"只有登录时才设置"的行为；skipAuth（login 等）自然不带 Authorization，不会命中。
    if (session.accessToken && this.visitTenantId !== undefined) {
      headers['visit-tenant-id'] = String(this.visitTenantId)
    }

    let res: Response
    try {
      res = await fetch(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs)
      })
    } catch (e) {
      throw new CliError('NETWORK_ERROR', `无法连接 ${this.fullBaseUrl}: ${(e as Error).message}`, { baseUrl: this.fullBaseUrl })
    }

    let body: unknown
    try {
      body = await res.json()
    } catch {
      throw new CliError('NETWORK_ERROR', `响应不是 JSON（HTTP ${res.status}，path=${path}）`, { baseUrl: this.fullBaseUrl })
    }
    return body as ApiEnvelope<T>
  }
}
