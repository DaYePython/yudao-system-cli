import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'node:module'
import { runCli, tempConfigHome } from '../helpers.js'

const packageJson = createRequire(import.meta.url)('../../package.json') as { version: string }

/**
 * e2e smoke（DESIGN.md §10.2 第三层）：真实 bin 进程，无后端依赖。
 * 覆盖：退出码 0/2/3/4/6、envelope 成功/失败两态 schema、非 TTY 自动 --json。
 * 全部命令用 --base-url 指向不存在的端口保证 hermetic（这些路径不发网络请求）。
 */
const ISOLATED = ['--base-url', 'http://127.0.0.1:59999', '--tenant-id', '1']

describe('e2e smoke（无后端依赖）', () => {
  const home = tempConfigHome()
  beforeAll(() => {})
  afterAll(() => home.cleanup())

  it('--version → exit 0，输出语义化版本号', async () => {
    const r = await runCli(['--version'])
    expect(r.code).toBe(0)
    expect(r.stdout.trim()).toBe(packageJson.version)
  })

  it('--help → exit 0，列出四大命令组', async () => {
    const r = await runCli(['--help'])
    expect(r.code).toBe(0)
    for (const cmd of ['auth', 'menu', 'dict', 'config']) {
      expect(r.stdout).toContain(cmd)
    }
  })

  it('未知命令 → exit 2（commander 用法错误映射）', async () => {
    const r = await runCli(['no-such-command'])
    expect(r.code).toBe(2)
    expect(r.stderr).toContain('help')
  })

  it('auth status 无凭据 → exit 4 + AUTH_NO_CREDENTIAL envelope（DESIGN.md M1 DoD）', async () => {
    const r = await runCli(['auth', 'status', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(4)
    expect(r.json?.ok).toBe(false)
    expect(r.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
    expect(r.json?.error?.hint).toContain('yudao auth login')
  })

  it('auth logout 无凭据 → 成功 envelope（成功态 schema 完整）', async () => {
    const r = await runCli(['auth', 'logout', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(0)
    const e = r.json
    expect(e.ok).toBe(true)
    expect(e.command).toBe('auth logout')
    expect(e.data).toEqual({ loggedOut: true, profile: 'local' })
    expect(Array.isArray(e.warnings)).toBe(true)
    expect(e.error).toBeNull()
    expect(e.meta.version).toBe(packageJson.version)
    expect(typeof e.meta.elapsedMs).toBe('number')
  })

  it('非 TTY 且未指定 --json → 自动 envelope（脚本/Agent 安全默认）', async () => {
    const r = await runCli(['auth', 'status', ...ISOLATED], { env: home.env() })
    expect(r.code).toBe(4)
    expect(r.json).not.toBeNull()
    expect(r.json.ok).toBe(false)
  })

  it('--profile 指向不存在的 env 文件且无其他配置来源 → exit 3', async () => {
    const r = await runCli(['auth', 'status', '--profile', 'e2e-no-such-profile', '--json'], { env: home.env() })
    expect(r.code).toBe(3)
    expect(['CONFIG_MISSING', 'PROFILE_NOT_FOUND']).toContain(r.json?.error?.code)
  })

  it('menu get 非数字 id → exit 2 USAGE_INVALID（参数校验先于网络）', async () => {
    const r = await runCli(['menu', 'get', 'abc', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error?.code).toBe('USAGE_INVALID')
  })

  it('--from-file 非法 NDJSON → exit 6 TRANSFORM_INVALID_INPUT（含行号）', async () => {
    const r = await runCli(['menu', 'create', '--from-file', '-', ...ISOLATED, '--json'], {
      env: home.env(),
      stdin: '{"name":"a","type":1}\n不是json的一行\n'
    })
    expect(r.code).toBe(6)
    expect(r.json?.error?.code).toBe('TRANSFORM_INVALID_INPUT')
    expect(r.json?.error?.message).toContain('第 2 行')
  })

  it('失败时 stdout 有 envelope 且 stderr 有人类摘要（双受众通道纪律）', async () => {
    const r = await runCli(['auth', 'status', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.json?.error).not.toBeNull()
    expect(r.stderr).toContain('AUTH_NO_CREDENTIAL')
    expect(r.stderr).toContain('提示')
  })

  it('--quiet：stderr 仅输出错误（进度噪音静默，错误仍保留）', async () => {
    const env = home.env()
    // --verbose 时 buildApiClient 的 profile 日志会出现在 stderr；--quiet 应压掉它但保留错误
    const noisy = await runCli(['menu', 'list', '--verbose', ...ISOLATED, '--json'], { env })
    expect(noisy.stderr).toContain('profile=')
    const quiet = await runCli(['menu', 'list', '--verbose', '--quiet', ...ISOLATED, '--json'], { env })
    expect(quiet.code).toBe(4)
    expect(quiet.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
    expect(quiet.stderr).not.toContain('profile=')
    expect(quiet.stderr).toContain('错误[AUTH_NO_CREDENTIAL]')
  })

  it('--help 关键 flags 与 cli-reference.md 对齐', async () => {
    const menuCreate = await runCli(['menu', 'create', '--help'])
    for (const flag of ['--type', '--parent', '--path', '--component', '--component-name', '--permission', '--from-file', '--dry-run']) {
      expect(menuCreate.stdout).toContain(flag)
    }
    const login = await runCli(['auth', 'login', '--help'])
    for (const flag of ['--username', '--password-stdin', '--tenant', '--show-token']) {
      expect(login.stdout).toContain(flag)
    }
    const cfgSet = await runCli(['config', 'set', '--help'])
    for (const flag of ['--name', '--category', '--visible', '--remark']) {
      expect(cfgSet.stdout).toContain(flag)
    }
    const dictData = await runCli(['dict', 'data', 'create', '--help'])
    for (const flag of ['--type', '--label', '--value', '--color']) {
      expect(dictData.stdout).toContain(flag)
    }
  })
})
