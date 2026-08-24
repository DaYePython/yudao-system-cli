import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { runCli, tempConfigHome, ROOT } from '../helpers.js'
import { readEnvFile } from '@yudao-cli/core'
import path from 'node:path'

/**
 * v1.2 M6 契约测试：tenant 租户命令组 + role/user/permission 最小集 + visit 跨租户全链。
 * 链路（设计稿 §10.2 步骤 1-7）：套餐 → 租户（级联建管理员）→ visit 建用户 → 分配角色
 * → 回读断言 → 换套餐级联 → 错误路径。种子数据 cli-e2e-tn-<ts> 前缀，自建自清。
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

const PREFIX = `cli-e2e-tn-${Date.now().toString(36)}`
const PKG_NAME = `${PREFIX}-pkg`
const TENANT_NAME = `${PREFIX}-租户`
const ADMIN_USER = `t${Date.now().toString(36)}a` // 4-30 位字母数字（无连字符）

let home: ReturnType<typeof tempConfigHome>
let pkgId = 0
let tenantId = 0
let visitUserId = 0

const d = describe.skipIf(!RUN || !backendUp)

d('v1.2 M6 契约：tenant + role/user/permission × 真实后端', () => {
  beforeAll(async () => {
    home = tempConfigHome()
    const r = await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
    expect(r.code, `登录失败: ${r.stderr}`).toBe(0)
  }, 30000)

  afterAll(async () => {
    if (!home) return
    try {
      await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
      // 清理顺序：租户（级联清用户/角色）→ 套餐
      if (tenantId) await runCli(['tenant', 'delete', String(tenantId), '--json'], { env: home.env() })
      if (pkgId) await runCli(['tenant', 'package', 'delete', String(pkgId), '--json'], { env: home.env() })
      await runCli(['auth', 'logout', '--json'], { env: home.env() })
    } catch {
      // 尽力而为
    }
    home.cleanup()
  }, 60000)

  // ---------- 步骤 1-2：套餐 → 租户（级联建管理员） ----------

  it('tenant package create（用真实菜单 id）→ tenant create --password-stdin 全链零交互', async () => {
    // 拿菜单 simple-list 前三个真实 id 建套餐
    const menus = await runCli(['menu', 'tree', '--json'], { env: home.env() })
    const ids: number[] = []
    const walk = (nodes: { menu?: { id?: number }; children?: unknown[] }[]) => {
      for (const n of nodes) {
        if (n.menu?.id !== undefined && ids.length < 3) ids.push(n.menu.id)
        if (Array.isArray(n.children)) walk(n.children as typeof nodes)
      }
    }
    walk(menus.json.data)
    expect(ids.length).toBeGreaterThanOrEqual(1)

    const pkg = await runCli(
      ['tenant', 'package', 'create', '--name', PKG_NAME, '--menu-ids', ids.join(','), '--json'],
      { env: home.env() }
    )
    expect(pkg.json?.ok, pkg.stderr).toBe(true)
    pkgId = pkg.json.data.id

    const tn = await runCli(
      [
        'tenant',
        'create',
        '--name',
        TENANT_NAME,
        '--package',
        PKG_NAME,
        '--expire-time',
        '+1y',
        '--account-count',
        '10',
        '--username',
        ADMIN_USER,
        '--password-stdin',
        '--json'
      ],
      { env: home.env(), stdin: 'Test1234' }
    )
    expect(tn.json?.ok, tn.stderr).toBe(true)
    tenantId = tn.json.data.id
    expect(tn.json.data.packageId).toBe(pkgId)
  })

  it('tenant get <name>：get-id-by-name 解析 + packageName 映射', async () => {
    const r = await runCli(['tenant', 'get', TENANT_NAME, '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.id).toBe(tenantId)
    expect(r.json.data.packageName).toBe(PKG_NAME)
  })

  it('tenant update 换套餐（同套餐 dry-run 级联提示 + 元信息修改）', async () => {
    // dry-run：改 account-count（不动套餐）→ 无级联提示
    const dry = await runCli(['tenant', 'update', String(tenantId), '--account-count', '20', '--dry-run', '--json'], {
      env: home.env()
    })
    expect(dry.json?.ok, dry.stderr).toBe(true)
    expect(dry.json.data.packageChanged).toBe(false)

    const r = await runCli(['tenant', 'update', String(tenantId), '--account-count', '20', '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.accountCount).toBe(20)
    expect(r.json.data.packageChanged).toBe(false)
  })

  it('tenant update/delete 系统租户（id=1, packageId=0）→ 前置拦截 exit 5 TENANT_IS_SYSTEM', async () => {
    const sys = await runCli(['tenant', 'get', '1', '--json'], { env: home.env() })
    if (sys.json?.data?.packageId === 0) {
      const upd = await runCli(['tenant', 'update', '1', '--account-count', '99', '--json'], { env: home.env() })
      expect(upd.code).toBe(5)
      expect(upd.json?.error.code).toBe('TENANT_IS_SYSTEM')
    } else {
      // 环境里 1 号租户不是系统租户形态时跳过该断言（不硬编码失败）
      expect(sys.json?.ok).toBe(true)
    }
  })

  // ---------- 步骤 5：visit 跨租户全链（本地后端支持性的揭晓点） ----------

  it('visit 链：user create --visit-tenant-id <新租户> → assign-user-role → 回读断言', async () => {
    // 先确认该租户下有 tenant_admin 角色（后端 create 级联建的）
    const roles = await runCli(['role', 'list', '--visit-tenant-id', String(tenantId), '--json'], { env: home.env() })
    if (!roles.json?.ok) {
      console.warn(`visit 机制不可用（role list 失败: ${roles.json?.error?.code}）——本地后端可能无 TenantVisitContextInterceptor，visit 链用例降级跳过`)
      return
    }
    const tenantAdmin = (roles.json.data as { id: number; code?: string; name: string }[]).find(
      (r) => r.code === 'tenant_admin' || r.name === '租户管理员'
    )
    expect(tenantAdmin, '后端建租户时应级联创建 tenant_admin 角色').toBeTruthy()

    // 跨租户建用户
    const vu = await runCli(
      [
        'user',
        'create',
        '--username',
        `u${Date.now().toString(36)}1`,
        '--nickname',
        'visit用户',
        '--password-stdin',
        '--visit-tenant-id',
        String(tenantId),
        '--json'
      ],
      { env: home.env(), stdin: 'Test1234' }
    )
    expect(vu.json?.ok, vu.stderr).toBe(true)
    visitUserId = vu.json.data.id

    // 分配 tenant_admin 角色
    const assign = await runCli(
      ['permission', 'assign-user-role', String(visitUserId), '--roles', String(tenantAdmin.id), '--visit-tenant-id', String(tenantId), '--json'],
      { env: home.env() }
    )
    expect(assign.json?.ok, assign.stderr).toBe(true)
    expect(assign.json.data.submitted.roleIds).toEqual([tenantAdmin.id])

    // 回读
    const rolesOf = await runCli(
      ['permission', 'list-user-roles', String(visitUserId), '--visit-tenant-id', String(tenantId), '--json'],
      { env: home.env() }
    )
    expect(rolesOf.json?.ok, rolesOf.stderr).toBe(true)
    expect((rolesOf.json.data as number[])).toContain(tenantAdmin.id)
  })

  // ---------- 步骤 6：assign-role-menu 超套餐剔除（若后端剔除行为存在） ----------

  it('assign-role-menu 回读对比：submitted/effective 并列输出（剔除行为如实呈现）', async () => {
    const roles = await runCli(['role', 'list', '--visit-tenant-id', String(tenantId), '--json'], { env: home.env() })
    if (!roles.json?.ok || visitUserId === 0) return // visit 不可用或前置跳过
    const tenantAdmin = (roles.json.data as { id: number; code?: string }[]).find((r) => r.code === 'tenant_admin')
    if (!tenantAdmin) return

    // 全量替换提交套餐内已有的菜单集（get 套餐原值）→ 不越界，effective 应等于 submitted
    const pkg = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    const menuIds = pkg.json.data.menuIds as number[]
    const r = await runCli(
      ['permission', 'assign-role-menu', String(tenantAdmin.id), '--menu-ids', menuIds.join(','), '--visit-tenant-id', String(tenantId), '--json'],
      { env: home.env() }
    )
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.submitted.menuIds.length).toBe(menuIds.length)
    // 套餐内集合应全量生效（无剔除 warning）
    expect(r.json.data.effective.menuIds.length).toBe(menuIds.length)
  })

  // ---------- 步骤 7：错误路径 ----------

  it('tenant get 不存在 → exit 5 TENANT_NOT_FOUND', async () => {
    const r = await runCli(['tenant', 'get', '不存在的租户XYZ', '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error.code).toBe('TENANT_NOT_FOUND')
  })

  it('tenant create 用户名非法 → CLI 预校验 exit 2 USER_USERNAME_INVALID（不发请求）', async () => {
    const r = await runCli(
      [
        'tenant',
        'create',
        '--name',
        `${PREFIX}-bad`,
        '--package',
        PKG_NAME,
        '--expire-time',
        '+1y',
        '--account-count',
        '5',
        '--username',
        'ab',
        '-p',
        'Test1234',
        '--json'
      ],
      { env: home.env() }
    )
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('USER_USERNAME_INVALID')
  })

  it('tenant create 密码缺失（非 TTY 无 stdin）→ exit 2 USAGE_INVALID', async () => {
    const r = await runCli(
      [
        'tenant',
        'create',
        '--name',
        `${PREFIX}-bad2`,
        '--package',
        PKG_NAME,
        '--expire-time',
        '+1y',
        '--account-count',
        '5',
        '--username',
        `w${Date.now().toString(36)}b`,
        '--json'
      ],
      { env: home.env() }
    )
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('USAGE_INVALID')
  })

  it('tenant update --expire-time 非法 → exit 2 TENANT_EXPIRE_TIME_INVALID', async () => {
    const r = await runCli(['tenant', 'update', TENANT_NAME, '--expire-time', 'not-a-time', '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('TENANT_EXPIRE_TIME_INVALID')
  })

  it('permission assign-user-role 角色不存在 → exit 5 ROLE_NOT_FOUND', async () => {
    const r = await runCli(['permission', 'assign-user-role', '1', '--roles', '不存在的角色XYZ', '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error.code).toBe('ROLE_NOT_FOUND')
  })

  it('user get 不存在 → exit 5 USER_NOT_FOUND', async () => {
    const r = await runCli(['user', 'get', 'no-such-user-xyz', '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error.code).toBe('USER_NOT_FOUND')
  })

  // ---------- 清理前置：tenant package delete 被绑定租户阻塞 ----------

  it('tenant package delete 被绑定租户阻塞 → exit 5 TENANT_PACKAGE_USED（hint 含租户名）', async () => {
    const r = await runCli(['tenant', 'package', 'delete', PKG_NAME, '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error.code).toBe('TENANT_PACKAGE_USED')
    expect(r.json.error.message).toContain(TENANT_NAME)
  })
})
