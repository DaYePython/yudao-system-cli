import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runCli, tempConfigHome, ROOT } from '../helpers.js'
import { readEnvFile, loadCredentials } from '@yudao-cli/core'

/**
 * 契约测试（DESIGN.md §10.2 第二层）：真实 bin 进程 × 本地 48080 真后端全链路。
 * 门控：YUDAO_CONTRACT_TEST=1 且后端健康探测通过，否则整文件 skip。
 * 数据隔离：菜单/字典/参数统一用时间戳前缀命名，afterAll 尽力清理；凭据用独立 XDG 目录。
 */
const RUN = process.env.YUDAO_CONTRACT_TEST === '1'

async function probeBackend(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/admin-api/system/tenant/get-id-by-name?name=__healthcheck__`, {
      headers: { 'tenant-id': '1' },
      signal: AbortSignal.timeout(2000)
    })
    return res.status < 500
  } catch {
    return false
  }
}

const envVars = readEnvFile(path.join(ROOT, '.env.local'))
const BASE_URL = process.env.YUDAO_TEST_BASE_URL ?? envVars.VITE_BASE_URL ?? 'http://localhost:48080'
const USERNAME = process.env.YUDAO_TEST_USERNAME ?? envVars.VITE_APP_DEFAULT_LOGIN_USERNAME ?? 'admin'
const PASSWORD = process.env.YUDAO_TEST_PASSWORD ?? envVars.VITE_APP_DEFAULT_LOGIN_PASSWORD ?? 'admin123'
const backendUp = RUN ? await probeBackend(BASE_URL) : false

const PREFIX = `cli-e2e-${Date.now().toString(36)}`
const DICT_TYPE = `${PREFIX}_sex`
const CFG_KEY = `${PREFIX}.demo`

let home: ReturnType<typeof tempConfigHome>
let dirMenuId = 0
let subMenuId = 0
let dictTypeId = 0

const d = describe.skipIf(!RUN || !backendUp)

d('契约测试：真实 bin × 真实后端', () => {
  beforeAll(async () => {
    home = tempConfigHome()
    const r = await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
    expect(r.code, `登录失败: ${r.stderr}`).toBe(0)
    expect(r.json?.ok).toBe(true)
  }, 30000)

  afterAll(async () => {
    if (!home) return
    try {
      // 重新登录保证清理凭据可用（logout 测试可能已注销）
      await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
      const list = await runCli(['menu', 'list', '--json'], { env: home.env() })
      const ids = ((list.json?.data ?? []) as { id: number; name: string }[]).filter((m) => m.name.startsWith(PREFIX)).map((m) => m.id)
      for (const id of ids) {
        await runCli(['menu', 'delete', String(id), '--force', '--yes', '--json'], { env: home.env() })
      }
      await runCli(['dict', 'type', 'delete', DICT_TYPE, '--force', '--json'], { env: home.env() })
      await runCli(['config', 'delete', CFG_KEY, '--force', '--json'], { env: home.env() })
      await runCli(['auth', 'logout', '--json'], { env: home.env() })
    } catch {
      // 尽力而为
    }
    home.cleanup()
  }, 60000)

  // ---------- auth ----------
  it('auth status：已登录，token 掩码指纹格式（前6…后4）', async () => {
    const r = await runCli(['auth', 'status', '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.loggedIn).toBe(true)
    expect(r.json.data.username).toBe(USERNAME)
    expect(r.json.data.accessTokenMasked).toMatch(/^\S{6}…\S{4}$/)
  })

  it('auth whoami：返回用户与权限', async () => {
    const r = await runCli(['auth', 'whoami', '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.user.username).toBe(USERNAME)
    expect(Array.isArray(r.json.data.permissions)).toBe(true)
  })

  it('auth login --token：注入模式跳过密码，status 标记 tokenOnly', async () => {
    const creds = loadCredentials('local', home.env())
    expect(creds, '前置：beforeAll 登录应已写入凭据').not.toBeNull()
    const r = await runCli(['auth', 'login', '--token', creds!.accessToken, '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.mode).toBe('token-inject')
    expect(r.json.data.username).toBe(USERNAME)
    expect(r.json.data.expiresTime).toBeNull()
    const st = await runCli(['auth', 'status', '--json'], { env: home.env() })
    expect(st.json?.data.tokenOnly).toBe(true)
    expect(st.json?.data.loggedIn).toBe(true)
    expect(st.json?.data.expiresAt).toBeNull()
    // 还原密码登录凭据（补回 refreshToken，后续用例保持可自动刷新）
    const re = await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
    expect(re.json?.ok).toBe(true)
  })

  // ---------- menu：三级一条龙 ----------
  it('menu create 目录（根级，path 自动纠正并出 warning）', async () => {
    const r = await runCli(
      ['menu', 'create', '--type', 'dir', '--name', `${PREFIX}-目录`, '--path', 'e2e-dir', '--icon', 'ep:pie-chart', '--json'],
      { env: home.env() }
    )
    expect(r.json?.ok).toBe(true)
    dirMenuId = r.json.data.id
    expect(r.json.warnings.some((w: { code: string }) => w.code === 'MENU_PATH_NORMALIZED')).toBe(true)
  })

  it('menu create 菜单（--parent 按 name 解析到目录）', async () => {
    const r = await runCli(
      [
        'menu',
        'create',
        '--type',
        'menu',
        '--name',
        `${PREFIX}-报表`,
        '--parent',
        `${PREFIX}-目录`,
        '--path',
        'sales',
        '--component',
        'report/sales/index',
        '--component-name',
        'ReportSales',
        '--permission',
        'report:sales:list',
        '--json'
      ],
      { env: home.env() }
    )
    expect(r.json?.ok).toBe(true)
    subMenuId = r.json.data.id
    expect(r.json.data.parentId).toBe(dirMenuId)
  })

  it('menu create 按钮（--parent 按 id 解析到菜单）', async () => {
    const r = await runCli(
      [
        'menu',
        'create',
        '--type',
        'button',
        '--name',
        `${PREFIX}-导出`,
        '--parent',
        String(subMenuId),
        '--permission',
        'report:sales:export',
        '--json'
      ],
      { env: home.env() }
    )
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.parentId).toBe(subMenuId)
  })

  it('menu get 回读：字段与创建一致（path 已纠正为 /e2e-dir）', async () => {
    const r = await runCli(['menu', 'get', String(dirMenuId), '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.path).toBe('/e2e-dir')
    expect(r.json.data.parentId).toBe(0)
    expect(r.json.data.status).toBe(0)
  })

  it('menu tree 包含新建目录', async () => {
    const r = await runCli(['menu', 'tree', '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(JSON.stringify(r.json.data)).toContain(`${PREFIX}-目录`)
  })

  it('menu list --parent 只看直接子级（1 条菜单）', async () => {
    const r = await runCli(['menu', 'list', '--parent', String(dirMenuId), '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data).toHaveLength(1)
    expect(r.json.data[0].id).toBe(subMenuId)
  })

  it('menu create 父级按 name 歧义 → exit 2 MENU_PARENT_AMBIGUOUS（用种子数据重名菜单）', async () => {
    // 后端有菜单名唯一校验（重名创建被拒"已经存在该名字的菜单"），无法自建重名；
    // 种子数据自带 87 组重名菜单（如"工具管理"×2）。此路径失败在父级解析，不落数据。
    const list = await runCli(['menu', 'list', '--json'], { env: home.env() })
    const counts = new Map<string, number>()
    for (const m of list.json.data as { name: string }[]) counts.set(m.name, (counts.get(m.name) ?? 0) + 1)
    const dupName = [...counts.entries()].find(([, c]) => c >= 2)?.[0] ?? '工具管理'
    const r = await runCli(
      ['menu', 'create', '--type', 'dir', '--name', `${PREFIX}-x`, '--parent', dupName, '--path', `/x-${Date.now()}`, '--json'],
      { env: home.env() }
    )
    expect(r.code).toBe(2)
    expect(r.json?.error?.code).toBe('MENU_PARENT_AMBIGUOUS')
    expect(r.json.error.message).toContain(dupName)
  })

  it('menu create 父级不存在 → exit 2 MENU_PARENT_NOT_FOUND', async () => {
    const r = await runCli(['menu', 'create', '--type', 'dir', '--name', 'x', '--parent', '绝对不存在的菜单名', '--path', '/x', '--json'], {
      env: home.env()
    })
    expect(r.code).toBe(2)
    expect(r.json?.error?.code).toBe('MENU_PARENT_NOT_FOUND')
  })

  it('menu delete 有子级被阻塞 → exit 5 MENU_HAS_CHILDREN', async () => {
    const r = await runCli(['menu', 'delete', String(dirMenuId), '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error?.code).toBe('MENU_HAS_CHILDREN')
  })

  it('menu delete --force --yes 递归删除，list 中消失', async () => {
    const r = await runCli(['menu', 'delete', String(dirMenuId), '--force', '--yes', '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.descendants).toHaveLength(2) // 按钮 + 菜单（自底向上）
    const list = await runCli(['menu', 'list', '--json'], { env: home.env() })
    const ids = (list.json.data as { id: number }[]).map((m) => m.id)
    expect(ids).not.toContain(dirMenuId)
    expect(ids).not.toContain(subMenuId)
  })

  // ---------- 401 自动刷新 ----------
  it('损坏 accessToken → 下一次请求自动刷新重放成功', async () => {
    const credPath = path.join(home.dir, 'yudao-cli', 'credentials-local.json')
    const creds = JSON.parse(readFileSync(credPath, 'utf-8'))
    creds.accessToken = 'deadbeef'.repeat(4)
    writeFileSync(credPath, JSON.stringify(creds))
    const r = await runCli(['dict', 'type', 'list', '--all', '--json'], { env: home.env() })
    expect(r.json?.ok).toBe(true)
    // 凭据文件已被刷新覆盖
    const after = JSON.parse(readFileSync(credPath, 'utf-8'))
    expect(after.accessToken).not.toContain('deadbeef')
  })

  // ---------- dict ----------
  it('dict type create → get by 字符串标识', async () => {
    const c = await runCli(['dict', 'type', 'create', '--name', `${PREFIX}性别`, '--type', DICT_TYPE, '--remark', 'e2e', '--json'], {
      env: home.env()
    })
    expect(c.json?.ok).toBe(true)
    dictTypeId = c.json.data.id
    const g = await runCli(['dict', 'type', 'get', DICT_TYPE, '--json'], { env: home.env() })
    expect(g.json?.ok).toBe(true)
    expect(g.json.data.id).toBe(dictTypeId)
  })

  it('dict data create ×2 → list --type 过滤', async () => {
    for (const [label, value, color] of [
      ['男', '1', 'primary'],
      ['女', '2', 'danger']
    ] as const) {
      const c = await runCli(
        ['dict', 'data', 'create', '--type', DICT_TYPE, '--label', label, '--value', value, '--color', color, '--json'],
        { env: home.env() }
      )
      expect(c.json?.ok).toBe(true)
    }
    const l = await runCli(['dict', 'data', 'list', '--type', DICT_TYPE, '--json'], { env: home.env() })
    expect(l.json?.ok).toBe(true)
    expect(l.json.data.total).toBe(2)
    expect(l.json.data.list.map((x: { label: string }) => x.label).sort()).toEqual(['女', '男'])
  })

  it('dict type delete 有数据被阻塞 → exit 5 DICT_TYPE_HAS_DATA；--force 连删', async () => {
    const blocked = await runCli(['dict', 'type', 'delete', DICT_TYPE, '--json'], { env: home.env() })
    expect(blocked.code).toBe(5)
    expect(blocked.json?.error?.code).toBe('DICT_TYPE_HAS_DATA')
    const forced = await runCli(['dict', 'type', 'delete', DICT_TYPE, '--force', '--json'], { env: home.env() })
    expect(forced.json?.ok).toBe(true)
    expect(forced.json.data.deletedData).toBe(2)
  })

  it('dict type get 已删除的类型 → exit 5 DICT_TYPE_NOT_FOUND', async () => {
    const r = await runCli(['dict', 'type', 'get', DICT_TYPE, '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error?.code).toBe('DICT_TYPE_NOT_FOUND')
  })

  // ---------- config ----------
  it('config set upsert：created → get → updated → delete', async () => {
    const s1 = await runCli(['config', 'set', CFG_KEY, 'v1', '--name', 'e2e测试参数', '--json'], { env: home.env() })
    expect(s1.json?.ok).toBe(true)
    expect(s1.json.data.action).toBe('created')
    const g = await runCli(['config', 'get', CFG_KEY, '--json'], { env: home.env() })
    expect(g.json?.data).toEqual({ key: CFG_KEY, value: 'v1' })
    const s2 = await runCli(['config', 'set', CFG_KEY, 'v2', '--json'], { env: home.env() })
    expect(s2.json.data.action).toBe('updated')
    const del = await runCli(['config', 'delete', CFG_KEY, '--json'], { env: home.env() })
    expect(del.json?.ok).toBe(true)
  })

  it('删除系统内置参数被拒绝 → exit 5', async () => {
    const r = await runCli(['config', 'delete', 'system.user.init-password', '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error?.message).toContain('系统内置')
  })

  // ---------- NDJSON 批量 ----------
  it('NDJSON 批量：1 成功 1 失败 → exit 7，逐行 envelope', async () => {
    const ok = JSON.stringify({ name: `${PREFIX}-batch目录`, type: 1, path: `/batch-${Date.now()}` })
    const bad = JSON.stringify({ name: `${PREFIX}-bad`, type: 2, path: 'x', component: 'a/b', parentId: 99999999 })
    const r = await runCli(['menu', 'create', '--from-file', '-', '--json'], { env: home.env(), stdin: `${ok}\n${bad}\n` })
    expect(r.code).toBe(7)
    const lines = r.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(lines).toHaveLength(2)
    expect(lines[0].ok).toBe(true)
    expect(lines[1].ok).toBe(false)
    expect(lines[1].error.code).toBe('MENU_PARENT_NOT_FOUND')
  })

  it('auth login 无任何 flag：凭据回退到 .env.local 的 VITE_APP_DEFAULT_LOGIN_*', async ({ skip }) => {
    // 显式传了 YUDAO_TEST_USERNAME 时该回退路径不适用
    if (process.env.YUDAO_TEST_USERNAME) return skip()
    const r = await runCli(['auth', 'login', '--json'], { env: home.env() })
    expect(r.code, r.stderr).toBe(0)
    expect(r.json?.ok).toBe(true)
    expect(r.json.data.username).toBe(envVars.VITE_APP_DEFAULT_LOGIN_USERNAME ?? 'admin')
  })

  // ---------- logout ----------
  it('auth logout → 清凭据，status 回到 exit 4', async () => {
    const out = await runCli(['auth', 'logout', '--json'], { env: home.env() })
    expect(out.json?.ok).toBe(true)
    const st = await runCli(['auth', 'status', '--json'], { env: home.env() })
    expect(st.code).toBe(4)
    expect(st.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
  })
})
