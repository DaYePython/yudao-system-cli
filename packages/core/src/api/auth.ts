import { ApiClient } from './http.js'
import { saveCredentials, clearCredentials, Credentials, credentialsPath } from '../session/credentials.js'

export interface LoginResult {
  credentials: Credentials
  credentialsPath: string
}

export interface AuthApi {
  login(username: string, password: string): Promise<LoginResult>
  /** 用现成 accessToken 建立会话（无 refreshToken；过期后需重新注入或密码登录） */
  loginWithToken(accessToken: string): Promise<LoginResult>
  logout(): Promise<void>
  getPermissionInfo(): Promise<PermissionInfo>
  getTenantIdByName(name: string): Promise<number>
}

export interface PermissionInfo {
  user: { id: number; username: string; nickname: string; deptId?: number }
  roles: string[]
  permissions: string[]
}

export function createAuthApi(client: ApiClient): AuthApi {
  return {
    async login(username, password) {
      const res = await client.request<{
        userId: number
        accessToken: string
        refreshToken: string
        expiresTime: number
      }>('/system/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: { username, password }
      })
      const creds: Credentials = {
        profile: client['profile'],
        baseUrl: client.baseUrl,
        tenantId: client.tenantId,
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        expiresTime: res.expiresTime,
        userId: res.userId,
        username,
        savedAt: Date.now()
      }
      const path = saveCredentials(creds, client['credEnv'])
      return { credentials: creds, credentialsPath: path }
    },

    async loginWithToken(accessToken) {
      // 先落盘占位凭据（ApiClient 会话从凭据文件读），再验证并补全用户信息；
      // 验证失败则清掉，避免留下已知无效的凭据
      const provisional: Credentials = {
        profile: client['profile'],
        baseUrl: client.baseUrl,
        tenantId: client.tenantId,
        accessToken,
        refreshToken: '',
        // 过期时间未知：存远期占位禁用过期预判刷新（无 refreshToken 可刷），失效由 401 兜底
        expiresTime: Number.MAX_SAFE_INTEGER,
        userId: 0,
        username: '',
        savedAt: Date.now(),
        tokenOnly: true
      }
      saveCredentials(provisional, client['credEnv'])
      try {
        const info = await this.getPermissionInfo()
        const creds: Credentials = { ...provisional, userId: info.user.id, username: info.user.username, savedAt: Date.now() }
        const path = saveCredentials(creds, client['credEnv'])
        return { credentials: creds, credentialsPath: path }
      } catch (err) {
        clearCredentials(client['profile'], client['credEnv'])
        throw err
      }
    },

    async logout() {
      await client.request('/system/auth/logout', { method: 'POST' })
    },

    async getPermissionInfo() {
      const res = await client.request<{
        user: PermissionInfo['user']
        roles: { code?: string; id?: number }[] | string[]
        permissions: string[]
      }>('/system/auth/get-permission-info')
      const roles = Array.isArray(res.roles) ? res.roles.map((r) => (typeof r === 'string' ? r : (r.code ?? String(r.id ?? '')))) : []
      return { user: res.user, roles, permissions: res.permissions ?? [] }
    },

    async getTenantIdByName(name) {
      return client.request<number>('/system/tenant/get-id-by-name', { params: { name }, skipAuth: true })
    }
  }
}

export { credentialsPath }
