import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { runCli, tempConfigHome, ROOT } from '../helpers.js'
import { readEnvFile } from '@yudao-cli/core'
import path from 'node:path'

/**
 * v1.2 租户套餐契约测试（设计稿 §10.2 M5 部分）：真实 bin × 本地 48080。
 * 门控：YUDAO_CONTRACT_TEST=1 且后端健康探测通过，否则整文件 skip。
 * 数据隔离：套餐 cli-e2e-pkg-<ts> 前缀，afterAll 尽力清理；凭据独立 XDG 目录。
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

const PREFIX = `cli-e2e-pkg-${Date.now().toString(36)}`
const PKG_NAME = `${PREFIX}-套餐`

let home: ReturnType<typeof tempConfigHome>
let pkgId = 0
let dirMenuId = 0
let menuId = 0
let btnMenuId = 0

const d = describe.skipIf(!RUN || !backendUp)

d('v1.2 契约：tenant package 命令组 × 真实后端', () => {
  beforeAll(async () => {
    home = tempConfigHome()
    const r = await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
    expect(r.code, `登录失败: ${r.stderr}`).toBe(0)
  }, 30000)

  afterAll(async () => {
    if (!home) return
    try {
      await runCli(['auth', 'login', '-u', USERNAME, '-p', PASSWORD, '--json'], { env: home.env() })
      if (pkgId) await runCli(['tenant', 'package', 'delete', String(pkgId), '--json'], { env: home.env() })
      // 清理测试菜单（menu delete --force --yes 递归）
      for (const id of [dirMenuId, menuId, btnMenuId]) {
        if (id) await runCli(['menu', 'delete', String(id), '--force', '--yes', '--json'], { env: home.env() })
      }
      await runCli(['auth', 'logout', '--json'], { env: home.env() })
    } catch {
      // 尽力而为
    }
    home.cleanup()
  }, 60000)

  // ---------- 前置：建三级测试菜单 ----------

  it('前置：menu create 三级（目录/菜单/按钮）供套餐引用', async () => {
    const dir = await runCli(
      ['menu', 'create', '--type', 'dir', '--name', `${PREFIX}-目录`, '--path', `/e2e-pkg-${Date.now().toString(36)}`, '--json'],
      { env: home.env() }
    )
    expect(dir.json?.ok, dir.stderr).toBe(true)
    dirMenuId = dir.json.data.id

    const menu = await runCli(
      [
        'menu',
        'create',
        '--type',
        'menu',
        '--name',
        `${PREFIX}-页面`,
        '--parent',
        String(dirMenuId),
        '--path',
        'page',
        '--component',
        'e2e/pkg/index',
        '--component-name',
        'E2ePkgIndex',
        '--json'
      ],
      { env: home.env() }
    )
    expect(menu.json?.ok, menu.stderr).toBe(true)
    menuId = menu.json.data.id

    const btn = await runCli(
      ['menu', 'create', '--type', 'button', '--name', `${PREFIX}-导出`, '--parent', String(menuId), '--permission', `${PREFIX}:export`, '--json'],
      { env: home.env() }
    )
    expect(btn.json?.ok, btn.stderr).toBe(true)
    btnMenuId = btn.json.data.id
  })

  // ---------- create / get / list ----------

  it('tenant package create --add-menu 目录：子树展开 + 祖先链补全（菜单树完整）', async () => {
    const r = await runCli(['tenant', 'package', 'create', '--name', PKG_NAME, '--add-menu', String(dirMenuId), '--json'], {
      env: home.env()
    })
    expect(r.json?.ok, r.stderr).toBe(true)
    pkgId = r.json.data.id
    // 目录+页面+按钮 全进套餐
    expect(r.json.data.menuIds).toEqual(expect.arrayContaining([dirMenuId, menuId, btnMenuId]))
  })

  it('tenant package get <id>：详情含 menuTree', async () => {
    const r = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.id).toBe(pkgId)
    expect(r.json.data.name).toBe(PKG_NAME)
    expect(Array.isArray(r.json.data.menuTree)).toBe(true)
    expect(r.json.data.menuIds).toEqual(expect.arrayContaining([dirMenuId, menuId, btnMenuId]))
  })

  it('tenant package get <name>：simple-list 按 name 解析', async () => {
    const r = await runCli(['tenant', 'package', 'get', PKG_NAME, '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.id).toBe(pkgId)
  })

  it('tenant package list：page 含 MENUS 数据；--all 走 simple-list', async () => {
    const r = await runCli(['tenant', 'package', 'list', '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    const row = (r.json.data.list as { id: number; menuIds: number[] }[]).find((p) => p.id === pkgId)
    expect(row, '新建套餐应出现在 page 列表').toBeTruthy()
    expect(row!.menuIds.length).toBeGreaterThanOrEqual(3) // A8：page 行含 menuIds

    const all = await runCli(['tenant', 'package', 'list', '--all', '--json'], { env: home.env() })
    expect(all.json?.ok, all.stderr).toBe(true)
    expect((all.json.data as { id: number }[]).some((p) => p.id === pkgId)).toBe(true)
  })

  // ---------- update：dry-run 同构 + 幂等 + 级联字段 ----------

  it('tenant package update --add-menu --dry-run：diff + body，不落库', async () => {
    // 再建一个独立菜单，加进套餐（增量）
    const extra = await runCli(
      ['menu', 'create', '--type', 'button', '--name', `${PREFIX}-查询`, '--parent', String(menuId), '--permission', `${PREFIX}:query`, '--json'],
      { env: home.env() }
    )
    expect(extra.json?.ok, extra.stderr).toBe(true)
    ;(globalThis as { __extraMenuId?: number }).__extraMenuId = extra.json.data.id

    const r = await runCli(['tenant', 'package', 'update', String(pkgId), '--add-menu', String(extra.json.data.id), '--dry-run', '--json'], {
      env: home.env()
    })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.dryRun).toBe(true)
    expect(r.json.data.diff.added.map((e: { id: number }) => e.id)).toEqual([extra.json.data.id])
    expect(r.json.data.diff.removed).toEqual([])
    expect(r.json.data.body.menuIds).toEqual(expect.arrayContaining([extra.json.data.id]))

    // dry-run 不落库：get 回读不含新菜单
    const got = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    expect(got.json.data.menuIds).not.toContain(extra.json.data.id)
  })

  it('tenant package update --add-menu 正式执行：dry-run 与正式 diff 同构；回读落库一致', async () => {
    const extraId = (globalThis as { __extraMenuId?: number }).__extraMenuId!
    const r = await runCli(['tenant', 'package', 'update', String(pkgId), '--add-menu', String(extraId), '--json'], {
      env: home.env()
    })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.diff.added.map((e: { id: number }) => e.id)).toEqual([extraId])
    expect(r.json.data.diff.removed).toEqual([])
    // 无绑定租户 → affectedTenants 空数组（级联影响字段始终存在）
    expect(r.json.data.affectedTenants).toEqual([])

    const got = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    expect(got.json.data.menuIds).toContain(extraId)
  })

  it('tenant package update 幂等：重复 add 同一菜单 → diff 为空 + NO_CHANGE 跳过提交', async () => {
    const extraId = (globalThis as { __extraMenuId?: number }).__extraMenuId!
    const r = await runCli(['tenant', 'package', 'update', String(pkgId), '--add-menu', String(extraId), '--json'], {
      env: home.env()
    })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.skipped).toBe(true)
    expect(r.json.data.diff.added).toEqual([])
    expect(r.json.warnings.some((w: { code: string }) => w.code === 'TENANT_PACKAGE_NO_CHANGE')).toBe(true)
  })

  it('tenant package update 不带 menu flags：只改 remark，menuIds 原样回传（无级联）', async () => {
    const before = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    const r = await runCli(['tenant', 'package', 'update', String(pkgId), '--remark', '契约测试改备注', '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    expect(r.json.data.remark).toBe('契约测试改备注')
    expect(r.json.data.menuIds.length).toBe(before.json.data.menuIds.length)
  })

  // ---------- 错误路径 ----------

  it('tenant package update --remove-menu 全部菜单 → exit 2 TENANT_PACKAGE_MENUS_EMPTY（防误操作拦截）', async () => {
    const before = await runCli(['tenant', 'package', 'get', String(pkgId), '--json'], { env: home.env() })
    const ids = (before.json.data.menuIds as number[]).map(String)
    const args = ['tenant', 'package', 'update', String(pkgId)]
    for (const id of ids) args.push('--remove-menu', id)
    const r = await runCli([...args, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('TENANT_PACKAGE_MENUS_EMPTY')
  })

  it('tenant package update --add-menu 不存在引用 → exit 2 MENU_REF_NOT_FOUND', async () => {
    const r = await runCli(['tenant', 'package', 'update', String(pkgId), '--add-menu', '999999999', '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('MENU_REF_NOT_FOUND')
  })

  it('tenant package update --menu-ids 与 --add-menu 互斥 → exit 2 USAGE_INVALID', async () => {
    const r = await runCli(
      ['tenant', 'package', 'update', String(pkgId), '--menu-ids', '1', '--add-menu', String(menuId), '--json'],
      { env: home.env() }
    )
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('USAGE_INVALID')
  })

  it('tenant package get 不存在 → exit 5 TENANT_PACKAGE_NOT_FOUND', async () => {
    const r = await runCli(['tenant', 'package', 'get', '999999999', '--json'], { env: home.env() })
    expect(r.code).toBe(5)
    expect(r.json?.error.code).toBe('TENANT_PACKAGE_NOT_FOUND')
  })

  it('tenant package create 空集合（无 menu flags）→ exit 2 TENANT_PACKAGE_MENUS_EMPTY', async () => {
    const r = await runCli(['tenant', 'package', 'create', '--name', `${PREFIX}-空`, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error.code).toBe('TENANT_PACKAGE_MENUS_EMPTY')
  })

  // ---------- delete ----------

  it('tenant package delete：无绑定租户 → 成功删除', async () => {
    const r = await runCli(['tenant', 'package', 'delete', String(pkgId), '--json'], { env: home.env() })
    expect(r.json?.ok, r.stderr).toBe(true)
    pkgId = 0 // 已删，afterAll 跳过
    const got = await runCli(['tenant', 'package', 'get', String(r.json.data.id), '--json'], { env: home.env() })
    expect(got.code).toBe(5)
  })
})
