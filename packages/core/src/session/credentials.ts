import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync, statSync, unlinkSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'

/** 登录后持久化的凭据（DESIGN.md §7.4） */
export interface Credentials {
  profile: string
  baseUrl: string
  tenantId: number
  accessToken: string
  refreshToken: string
  /** 毫秒时间戳 */
  expiresTime: number
  userId: number
  username: string
  savedAt: number
  /** --token 注入模式：无 refreshToken，expiresTime 为远期占位（禁用预判刷新，由 401 兜底） */
  tokenOnly?: boolean
}

/** 凭据文件根目录（XDG 语义；测试可注入） */
export function credentialsDir(env: { XDG_CONFIG_HOME?: string; HOME?: string; APPDATA?: string } = process.env): string {
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, 'yudao-cli')
  if (env.APPDATA) return join(env.APPDATA, 'yudao-cli')
  return join(env.HOME ?? homedir(), '.config', 'yudao-cli')
}

export function credentialsPath(profile: string, env?: Parameters<typeof credentialsDir>[0]): string {
  return join(credentialsDir(env), `credentials-${profile}.json`)
}

export function loadCredentials(profile: string, env?: Parameters<typeof credentialsDir>[0]): Credentials | null {
  const path = credentialsPath(profile, env)
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as Credentials
  } catch {
    return null
  }
}

export function saveCredentials(creds: Credentials, env?: Parameters<typeof credentialsDir>[0]): string {
  const path = credentialsPath(creds.profile, env)
  const dir = dirname(path)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  // 原子写：先写临时文件再改名，避免半截 JSON
  const tmp = `${path}.tmp-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(creds, null, 2) + '\n', 'utf-8')
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
  return path
}

/** 权限过宽时返回 true（供调用方 warning 提示修复） */
export function credentialsPermissionsTooWide(path: string): boolean {
  try {
    const mode = statSync(path).mode & 0o777
    return (mode & 0o077) !== 0
  } catch {
    return false
  }
}

export function clearCredentials(profile: string, env?: Parameters<typeof credentialsDir>[0]): void {
  const path = credentialsPath(profile, env)
  if (existsSync(path)) unlinkSync(path)
}

/** token 前 6 后 4 的掩码指纹（DESIGN.md §7.4：永不输出明文） */
export function maskToken(token: string): string {
  if (!token) return ''
  if (token.length <= 10) return `${token.slice(0, 2)}…`
  return `${token.slice(0, 6)}…${token.slice(-4)}`
}
