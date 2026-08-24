import { readFileSync, existsSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { CliError } from '../errors.js'

export interface ResolvedConfig {
  profile: string
  baseUrl: string
  apiUrl: string
  tenantId: number
  timeoutMs: number
  /** 跨租户访问头 visit-tenant-id（undefined = 不发送；v1.2 设计稿 §7.1） */
  visitTenantId?: number
  /** 配置来源快照，auth status 展示用 */
  sources: Record<string, 'flag' | 'env' | 'file' | 'default'>
}

export interface ConfigInputs {
  profile?: string
  baseUrl?: string
  apiUrl?: string
  tenantId?: number
  timeoutMs?: number
  /** visit-tenant-id 覆盖：数字值（0 = 显式不发送）；undefined = 走 env 链 */
  visitTenantId?: number
  /** env 文件查找根目录（默认 cwd） */
  cwd?: string
  /** 进程环境变量（默认 process.env，测试可注入） */
  env?: Record<string, string | undefined>
}

const DEFAULT_TIMEOUT_MS = 15000

/**
 * 从 cwd 向上逐级查找 `.env.<profile>`（同 git 查找 .git 的行为）；
 * 找不到返回 null。全局安装的 bin 在任意子目录运行都能命中仓库根的 env 文件。
 */
export function findEnvFile(profile: string, cwd: string = process.cwd()): string | null {
  const name = `.env.${profile}`
  let dir = resolve(cwd)
  for (;;) {
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/**
 * 配置优先级链（DESIGN.md §7.1）：
 * flag > 进程环境变量(YUDAO_*) > profile env 文件(.env.<profile>，兼容 VITE_*) > 默认值
 */
export function resolveConfig(inputs: ConfigInputs = {}): ResolvedConfig {
  const profile = inputs.profile ?? process.env.YUDAO_PROFILE ?? 'local'
  const cwd = inputs.cwd ?? process.cwd()
  const env: Record<string, string | undefined> = inputs.env ?? process.env

  const fileVars = readEnvFile(findEnvFile(profile, cwd) ?? resolve(cwd, `.env.${profile}`))
  const sources: ResolvedConfig['sources'] = {}

  const pick = (key: string, opts: { flag?: string; envName: string; fileNames: string[]; fallback?: string }): string | undefined => {
    if (opts.flag !== undefined) {
      sources[key] = 'flag'
      return opts.flag
    }
    const envVal = env[opts.envName]
    if (envVal !== undefined && envVal !== '') {
      sources[key] = 'env'
      return envVal
    }
    for (const name of opts.fileNames) {
      if (fileVars[name] !== undefined && fileVars[name] !== '') {
        sources[key] = 'file'
        return fileVars[name]
      }
    }
    return opts.fallback
  }

  const baseUrlRaw = pick('baseUrl', { flag: inputs.baseUrl, envName: 'YUDAO_BASE_URL', fileNames: ['VITE_BASE_URL', 'YUDAO_BASE_URL'] })
  const apiUrlRaw = pick('apiUrl', {
    flag: inputs.apiUrl,
    envName: 'YUDAO_API_URL',
    fileNames: ['VITE_API_URL', 'YUDAO_API_URL'],
    fallback: '/admin-api'
  })
  const tenantRaw = pick('tenantId', {
    flag: inputs.tenantId !== undefined ? String(inputs.tenantId) : undefined,
    envName: 'YUDAO_TENANT_ID',
    fileNames: ['VITE_TENANT_ID', 'YUDAO_TENANT_ID']
  })
  const timeoutRaw = pick('timeoutMs', {
    flag: inputs.timeoutMs !== undefined ? String(inputs.timeoutMs) : undefined,
    envName: 'YUDAO_TIMEOUT',
    fileNames: ['YUDAO_TIMEOUT'],
    fallback: String(DEFAULT_TIMEOUT_MS)
  })

  // visit-tenant-id 优先级链（v1.2 设计稿 §7.1）：flag（0=显式不发送）> YUDAO_VISIT_TENANT_ID
  // > .env 文件（VITE_VISIT_TENANT_ID 规范拼写优先，VITE_VISTIT_TENANT_ID 既有拼写兼容）> 不发送。
  // flag 显式传 0 时直接短路为"不发送"，sources 记 flag。
  let visitTenantId: number | undefined
  if (inputs.visitTenantId !== undefined) {
    if (inputs.visitTenantId === 0) {
      sources['visitTenantId'] = 'flag'
    } else {
      sources['visitTenantId'] = 'flag'
      visitTenantId = inputs.visitTenantId
    }
  } else {
    const visitRaw =
      env['YUDAO_VISIT_TENANT_ID'] !== undefined && env['YUDAO_VISIT_TENANT_ID'] !== ''
        ? env['YUDAO_VISIT_TENANT_ID']
        : fileVars['VITE_VISIT_TENANT_ID'] !== undefined && fileVars['VITE_VISIT_TENANT_ID'] !== ''
          ? fileVars['VITE_VISIT_TENANT_ID']
          : fileVars['VITE_VISTIT_TENANT_ID']
    if (visitRaw !== undefined && visitRaw !== '') {
      if (!/^\d+$/.test(visitRaw)) {
        throw new CliError('VISIT_TENANT_INVALID', `visit-tenant-id 配置不是合法数字: ${visitRaw}`, { value: visitRaw })
      }
      const n = Number(visitRaw)
      if (n > 0) {
        visitTenantId = n
        sources['visitTenantId'] = env['YUDAO_VISIT_TENANT_ID'] === visitRaw ? 'env' : 'file'
      }
      // n === 0：env 层的 0 视为"不发送"（与 flag 0 同义），不报错
    }
  }

  if (!baseUrlRaw) {
    throw new CliError('CONFIG_MISSING', `缺少 baseUrl 配置（profile=${profile}）`, { field: 'BASE_URL', profile, flag: 'base-url' })
  }
  if (!tenantRaw || Number.isNaN(Number(tenantRaw))) {
    throw new CliError('CONFIG_MISSING', `缺少或非法的 tenantId 配置（profile=${profile}）`, {
      field: 'TENANT_ID',
      profile,
      flag: 'tenant-id'
    })
  }

  const baseUrl = baseUrlRaw.replace(/\/+$/, '')
  const apiUrl = (apiUrlRaw ?? '/admin-api').startsWith('/') ? (apiUrlRaw ?? '/admin-api') : `/${apiUrlRaw ?? '/admin-api'}`
  const timeoutMs = Number(timeoutRaw)

  return { profile, baseUrl, apiUrl, tenantId: Number(tenantRaw), timeoutMs, visitTenantId, sources }
}

/** 解析 .env 文件（支持带单引号/双引号值与 # 注释行）；文件不存在返回空对象 */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  const vars: Record<string, string> = {}
  const lines = readFileSync(path, 'utf-8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    // 行内注释（仅对未加引号的值生效）
    if (!value.startsWith('"') && !value.startsWith("'")) {
      const hashIdx = value.indexOf(' #')
      if (hashIdx !== -1) value = value.slice(0, hashIdx).trim()
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    vars[key] = value
  }
  return vars
}
