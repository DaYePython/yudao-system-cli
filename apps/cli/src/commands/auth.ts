import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import {
  resolveConfig,
  ApiClient,
  createAuthApi,
  loadCredentials,
  clearCredentials,
  credentialsPath,
  credentialsPermissionsTooWide,
  maskToken,
  CliError,
  readEnvFile,
  findEnvFile
} from '@yudao-cli/core'

export interface GlobalOpts {
  json?: boolean
  profile?: string
  baseUrl?: string
  apiUrl?: string
  tenantId?: string
  timeout?: string
  visitTenantId?: string
  verbose?: boolean
  quiet?: boolean
  noColor?: boolean
}

/** 装配一个绑定 profile 的 API 客户端（命令处理器共用） */
export function buildApiClient(globalOpts: GlobalOpts, renderer: Renderer): ApiClient {
  if (globalOpts.visitTenantId !== undefined && !/^\d+$/.test(globalOpts.visitTenantId)) {
    throw new CliError('VISIT_TENANT_INVALID', `--visit-tenant-id 不是合法数字: ${globalOpts.visitTenantId}`, {
      value: globalOpts.visitTenantId
    })
  }
  const config = resolveConfig({
    profile: globalOpts.profile,
    baseUrl: globalOpts.baseUrl,
    apiUrl: globalOpts.apiUrl,
    tenantId: globalOpts.tenantId !== undefined ? Number(globalOpts.tenantId) : undefined,
    timeoutMs: globalOpts.timeout !== undefined ? Number(globalOpts.timeout) : undefined,
    visitTenantId: globalOpts.visitTenantId !== undefined ? Number(globalOpts.visitTenantId) : undefined
  })
  renderer.log(
    `profile=${config.profile} → ${config.baseUrl}${config.apiUrl} tenant-id=${config.tenantId}` +
      (config.visitTenantId !== undefined ? ` visit-tenant-id=${config.visitTenantId}` : '')
  )
  if (config.visitTenantId !== undefined && config.visitTenantId === config.tenantId) {
    renderer.log('visit-tenant-id 与 tenant-id 相同，等价于本租户操作')
  }
  return new ApiClient({
    baseUrl: config.baseUrl,
    apiUrl: config.apiUrl,
    tenantId: config.tenantId,
    profile: config.profile,
    timeoutMs: config.timeoutMs,
    visitTenantId: config.visitTenantId,
    hooks: { onRefreshed: (msg) => renderer.log(msg) },
    log: (msg) => renderer.log(msg)
  })
}

/** 非 TTY 交互保护：读取 stdin 一行 */
async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8').trim()
}

export function registerAuthCommand(program: Command, version: string): void {
  const auth = program.command('auth').description('会话管理：登录 / 注销 / 状态 / 当前用户')

  auth
    .command('login')
    .description('登录并持久化 token 到凭据文件（0600）')
    .option('-u, --username <name>', '用户名（缺省按 flag > env(YUDAO_USERNAME) > .env 文件 VITE_APP_DEFAULT_LOGIN_USERNAME）')
    .option('-p, --password <pwd>', '密码（会进 shell 历史，推荐 --password-stdin）')
    .option('--password-stdin', '从 stdin 读密码（echo "$PWD" | yudao auth login -u admin --password-stdin）')
    .option('--tenant <name|id>', '租户名或 id；给名字时先调 get-id-by-name 换 id')
    .option('--token <accessToken>', '直接注入 accessToken 建立会话（跳过用户名密码；无自动刷新，失效后重新注入或密码登录）')
    .option('--show-token', '登录成功后打印 accessToken（仅调试用；会暴露凭据，脚本勿用）')
    .action(async (opts, cmd) => {
      const globalOpts = (cmd.parent?.parent?.opts() ?? {}) as GlobalOpts
      const jsonMode = shouldJson(globalOpts)
      const renderer = new Renderer({
        command: 'auth login',
        meta: { version, profile: globalOpts.profile ?? 'local' },
        jsonMode,
        verbose: !!globalOpts.verbose,
        quiet: !!globalOpts.quiet
      })
      try {
        const config = resolveConfig({
          profile: globalOpts.profile,
          baseUrl: globalOpts.baseUrl,
          apiUrl: globalOpts.apiUrl,
          tenantId: globalOpts.tenantId !== undefined ? Number(globalOpts.tenantId) : undefined
        })

        // 租户解析：--tenant 给数字 id 直接用；给名字先调 get-id-by-name 换 id
        let tenantId = config.tenantId
        if (opts.tenant !== undefined) {
          if (/^\d+$/.test(String(opts.tenant))) {
            tenantId = Number(opts.tenant)
          } else {
            const lookupApi = createAuthApi(buildApiClient({ ...globalOpts, tenantId: String(config.tenantId) }, renderer))
            tenantId = await lookupApi.getTenantIdByName(String(opts.tenant))
            renderer.log(`租户 "${opts.tenant}" → id=${tenantId}`)
          }
        }
        const api = createAuthApi(buildApiClient({ ...globalOpts, tenantId: String(tenantId) }, renderer))

        // --token 注入模式：跳过用户名密码，token 验证后落盘（优先于 -u/-p）
        if (opts.token !== undefined) {
          if (opts.username !== undefined || opts.password !== undefined || opts.passwordStdin) {
            renderer.log('已提供 --token，忽略用户名/密码登录')
          }
          const result = await api.loginWithToken(opts.token)
          if (credentialsPermissionsTooWide(result.credentialsPath)) {
            renderer.warn('CREDENTIALS_PERMS', `凭据文件权限过宽: ${result.credentialsPath}，建议 chmod 600`)
          }
          const data = {
            mode: 'token-inject' as const,
            username: result.credentials.username,
            userId: result.credentials.userId,
            expiresTime: null,
            accessTokenMasked: maskToken(result.credentials.accessToken),
            refreshTokenMasked: '',
            credentialsPath: result.credentialsPath,
            ...(opts.showToken ? { accessToken: result.credentials.accessToken } : {})
          }
          process.exitCode = renderer.ok(
            data,
            (d) =>
              `登录成功（--token 注入）: ${d.username} (userId=${d.userId})\ntoken: ${d.accessTokenMasked} / refresh: (无，过期需重新注入)\n凭据: ${d.credentialsPath}\n过期: 未知（注入 token 不携带过期信息）\n`
          )
          return
        }

        // 凭据收集：flag > env > .env 文件默认值 > TTY 交互；非 TTY 无来源 → exit 4
        const fileVars = readEnvVarsFor(config.profile)
        const username = opts.username ?? process.env.YUDAO_USERNAME ?? fileVars.VITE_APP_DEFAULT_LOGIN_USERNAME
        let password = opts.password ?? process.env.YUDAO_PASSWORD ?? fileVars.VITE_APP_DEFAULT_LOGIN_PASSWORD
        if (!password && opts.passwordStdin) password = await readStdinLine()
        if (!password && process.stdin.isTTY) {
          process.stderr.write('密码: ')
          password = await readStdinLine()
        }
        if (!username || !password) {
          throw new CliError(
            'AUTH_NO_CREDENTIAL',
            `缺少登录凭据（username=${username ? '有' : '无'}，password=${password ? '有' : '无'}；非 TTY 不会提示输入）`
          )
        }

        const result = await api.login(username, password)
        if (credentialsPermissionsTooWide(result.credentialsPath)) {
          renderer.warn('CREDENTIALS_PERMS', `凭据文件权限过宽: ${result.credentialsPath}，建议 chmod 600`)
        }
        const data = {
          username,
          userId: result.credentials.userId,
          expiresTime: result.credentials.expiresTime,
          accessTokenMasked: maskToken(result.credentials.accessToken),
          refreshTokenMasked: maskToken(result.credentials.refreshToken),
          credentialsPath: result.credentialsPath,
          ...(opts.showToken ? { accessToken: result.credentials.accessToken } : {})
        }
        process.exitCode = renderer.ok(
          data,
          (d) =>
            `登录成功: ${d.username} (userId=${d.userId})\ntoken: ${d.accessTokenMasked} / refresh: ${d.refreshTokenMasked}\n凭据: ${d.credentialsPath}\n过期: ${new Date(d.expiresTime).toLocaleString()}\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  auth
    .command('logout')
    .description('注销后端会话（尽力而为）并删除本地凭据')
    .action(async (_opts, cmd) => {
      const globalOpts = (cmd.parent?.parent?.opts() ?? {}) as GlobalOpts
      const jsonMode = shouldJson(globalOpts)
      const profile = globalOpts.profile ?? 'local'
      const renderer = new Renderer({
        command: 'auth logout',
        meta: { version, profile },
        jsonMode,
        verbose: !!globalOpts.verbose,
        quiet: !!globalOpts.quiet
      })
      try {
        const creds = loadCredentials(profile)
        if (creds) {
          try {
            await createAuthApi(buildApiClient(globalOpts, renderer)).logout()
          } catch (err) {
            renderer.warn('LOGOUT_UPSTREAM_FAILED', `后端注销失败（本地凭据仍会清除）: ${(err as Error).message}`)
          }
        }
        clearCredentials(profile)
        process.exitCode = renderer.ok({ loggedOut: true, profile }, () => `已注销并清除凭据（profile=${profile}）\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  auth
    .command('status')
    .description('显示当前会话与凭据状态（排障第一入口；绝不输出 token 明文）')
    .action(async (_opts, cmd) => {
      const globalOpts = (cmd.parent?.parent?.opts() ?? {}) as GlobalOpts
      const jsonMode = shouldJson(globalOpts)
      const profile = globalOpts.profile ?? 'local'
      const renderer = new Renderer({
        command: 'auth status',
        meta: { version, profile },
        jsonMode,
        verbose: !!globalOpts.verbose,
        quiet: !!globalOpts.quiet
      })
      try {
        const config = resolveConfig({
          profile: globalOpts.profile,
          baseUrl: globalOpts.baseUrl,
          apiUrl: globalOpts.apiUrl,
          tenantId: globalOpts.tenantId !== undefined ? Number(globalOpts.tenantId) : undefined,
          visitTenantId:
            globalOpts.visitTenantId !== undefined && /^\d+$/.test(globalOpts.visitTenantId)
              ? Number(globalOpts.visitTenantId)
              : undefined
        })
        const creds = loadCredentials(profile)
        // DESIGN.md M1 DoD：无凭据 → exit 4 + hint（envelope 含引导重登信息）
        if (!creds) {
          throw new CliError('AUTH_NO_CREDENTIAL', `profile=${profile} 未登录（凭据文件不存在: ${credentialsPath(profile)}）`)
        }
        const path = credentialsPath(profile)
        const expired = creds.expiresTime <= Date.now()
        const data = {
          profile,
          baseUrl: config.baseUrl,
          apiUrl: config.apiUrl,
          tenantId: config.tenantId,
          visitTenantId: config.visitTenantId ?? null,
          visitTenantSource: (config.sources['visitTenantId'] as string | undefined) ?? null,
          tokenSource: path,
          loggedIn: true,
          username: creds.username,
          accessTokenMasked: maskToken(creds.accessToken),
          refreshTokenMasked: maskToken(creds.refreshToken),
          expiresTime: creds.expiresTime,
          expiresAt: creds.tokenOnly ? null : new Date(creds.expiresTime).toISOString(),
          expired,
          refreshable: !!creds.refreshToken,
          tokenOnly: !!creds.tokenOnly
        }
        process.exitCode = renderer.ok(data, (d) => {
          const lines = [
            `profile:    ${d.profile}`,
            `base-url:   ${d.baseUrl}${d.apiUrl}`,
            `tenant-id:  ${d.tenantId}`,
            `visit:      ${d.visitTenantId !== null ? `${d.visitTenantId}（来源: ${d.visitTenantSource}；跨租户操作将落到该租户）` : '（未配置，全部请求按登录租户）'}`,
            `状态:       ${d.tokenOnly ? '已登录（--token 注入，无自动刷新）' : d.expired ? 'token 已过期（下次请求将自动刷新）' : '已登录'}`,
            `用户:       ${d.username}`,
            `access:     ${d.accessTokenMasked}`,
            `refresh:    ${d.refreshTokenMasked}`,
            `过期时间:   ${d.tokenOnly ? '未知（--token 注入不携带过期信息）' : d.expiresAt}`,
            `凭据文件:   ${d.tokenSource}`
          ]
          return lines.join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  auth
    .command('whoami')
    .description('显示当前用户与权限概要（调 get-permission-info）')
    .action(async (_opts, cmd) => {
      const globalOpts = (cmd.parent?.parent?.opts() ?? {}) as GlobalOpts
      const jsonMode = shouldJson(globalOpts)
      const profile = globalOpts.profile ?? 'local'
      const renderer = new Renderer({
        command: 'auth whoami',
        meta: { version, profile },
        jsonMode,
        verbose: !!globalOpts.verbose,
        quiet: !!globalOpts.quiet
      })
      try {
        const info = await createAuthApi(buildApiClient(globalOpts, renderer)).getPermissionInfo()
        process.exitCode = renderer.ok(info, (d) => {
          const lines = [
            `用户:   ${d.user.nickname} (${d.user.username}, id=${d.user.id})`,
            `角色:   ${d.roles.length > 0 ? d.roles.join(', ') : '(无)'}`,
            `权限:   ${d.permissions.length} 项${d.permissions.length > 0 ? `（${d.permissions.slice(0, 10).join(', ')}${d.permissions.length > 10 ? ' …' : ''}）` : ''}`
          ]
          return lines.join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

/** 非 TTY 自动 --json（DESIGN.md §5.3） */
export function shouldJson(globalOpts: GlobalOpts): boolean {
  if (globalOpts.json !== undefined) return true
  return !process.stdout.isTTY
}

function readEnvVarsFor(profile: string): Record<string, string> {
  // 与 resolveConfig 同源：向上查找 .env.<profile>（全局 bin 在任意子目录可用）
  const file = findEnvFile(profile)
  return file ? readEnvFile(file) : {}
}
