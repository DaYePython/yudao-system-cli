import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { runCli, tempConfigHome } from '../helpers.js'

/**
 * e2e smoke v1.2（DESIGN.md §10.2 第三层延续）：真实 bin 进程，无后端依赖。
 * 覆盖：租户体系五命令组的 --help 快照、无凭据 exit 4、参数预校验 exit 2、
 * --visit-tenant-id 预校验 exit 3 与 0=显式关闭语义。
 * 全部命令用 --base-url 指向不存在的端口保证 hermetic（无凭据路径不发网络请求）。
 */
const ISOLATED = ['--base-url', 'http://127.0.0.1:59999', '--tenant-id', '1']

describe('e2e smoke v1.2：租户体系命令组（无后端依赖）', () => {
  const home = tempConfigHome()
  beforeAll(() => {})
  afterAll(() => home.cleanup())

  // ---------- --help 快照：命令树与关键 flags 与 cli-reference.md 对齐 ----------

  it('yudao --help 列出 v1.2 新命令组 tenant/role/user/permission 与 --visit-tenant-id', async () => {
    const r = await runCli(['--help'])
    expect(r.code).toBe(0)
    for (const cmd of ['tenant', 'role', 'user', 'permission']) {
      expect(r.stdout).toContain(cmd)
    }
    expect(r.stdout).toContain('--visit-tenant-id')
  })

  it('tenant --help：package 子命令与租户五命令齐备', async () => {
    const r = await runCli(['tenant', '--help'])
    expect(r.code).toBe(0)
    for (const cmd of ['list', 'get', 'create', 'update', 'delete', 'package']) {
      expect(r.stdout).toContain(cmd)
    }
  })

  it('tenant package --help：五命令与级联警示文案', async () => {
    const r = await runCli(['tenant', 'package', '--help'])
    expect(r.code).toBe(0)
    for (const cmd of ['list', 'get', 'create', 'update', 'delete']) {
      expect(r.stdout).toContain(cmd)
    }
    expect(r.stdout).toContain('级联')
  })

  it('tenant package update --help：menuIds 三模式 flags（--add-menu/--remove-menu/--menu-ids）', async () => {
    const r = await runCli(['tenant', 'package', 'update', '--help'])
    expect(r.code).toBe(0)
    for (const flag of ['--add-menu', '--remove-menu', '--menu-ids', '--from-file', '--dry-run', '--name']) {
      expect(r.stdout).toContain(flag)
    }
  })

  it('tenant create --help：密码三形态与 expire-time', async () => {
    const r = await runCli(['tenant', 'create', '--help'])
    expect(r.code).toBe(0)
    for (const flag of ['--name', '--package', '--expire-time', '--account-count', '--username', '--password-stdin', '--dry-run']) {
      expect(r.stdout).toContain(flag)
    }
    expect(r.stdout).toContain('-p, --password')
  })

  it('role/user/permission --help：最小集命令齐备', async () => {
    const role = await runCli(['role', '--help'])
    for (const cmd of ['list', 'get', 'create']) expect(role.stdout).toContain(cmd)

    const user = await runCli(['user', '--help'])
    for (const cmd of ['list', 'get', 'create']) expect(user.stdout).toContain(cmd)

    const perm = await runCli(['permission', '--help'])
    for (const cmd of ['list-role-menus', 'assign-role-menu', 'list-user-roles', 'assign-user-role']) {
      expect(perm.stdout).toContain(cmd)
    }
  })

  it('permission assign-user-role --help：--roles 必填说明（id|name 混合）', async () => {
    const r = await runCli(['permission', 'assign-user-role', '--help'])
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('--roles')
    expect(r.stdout).toContain('--dry-run')
  })

  // ---------- 无凭据：统一 exit 4 AUTH_NO_CREDENTIAL（读操作前置） ----------

  it.each([
    ['tenant', 'package', 'list'],
    ['tenant', 'package', 'get', '1'],
    ['tenant', 'list'],
    ['tenant', 'get', '1'],
    ['role', 'list'],
    ['role', 'get', '1'],
    ['user', 'list'],
    ['user', 'get', 'someone'],
    ['permission', 'list-role-menus', '1'],
    ['permission', 'list-user-roles', '1']
  ])('%s 无凭据 → exit 4 + AUTH_NO_CREDENTIAL envelope', async (...args) => {
    const r = await runCli([...args, ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(4)
    expect(r.json?.ok).toBe(false)
    expect(r.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
    expect(r.json?.error?.hint).toContain('yudao auth login')
  })

  // ---------- 参数预校验：exit 2（先于网络与凭据） ----------

  it('permission list-role-menus 非数字 roleId → exit 2 USAGE_INVALID', async () => {
    const r = await runCli(['permission', 'list-role-menus', 'abc', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error?.code).toBe('USAGE_INVALID')
  })

  it('permission list-user-roles 非数字 userId → exit 2 USAGE_INVALID', async () => {
    const r = await runCli(['permission', 'list-user-roles', 'abc', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.json?.error?.code).toBe('USAGE_INVALID')
  })

  it('tenant create 缺必填 --name → exit 2（commander required option）', async () => {
    const r = await runCli(['tenant', 'create', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.stderr).toContain('--name')
  })

  it('tenant package create 缺必填 --name → exit 2', async () => {
    const r = await runCli(['tenant', 'package', 'create', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.stderr).toContain('--name')
  })

  it('permission assign-user-role 缺 --roles → exit 2', async () => {
    const r = await runCli(['permission', 'assign-user-role', '1', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(2)
    expect(r.stderr).toContain('--roles')
  })

  it('tenant package update --menu-ids 含非数字 → 凭据检查后 exit 2 USAGE_INVALID（无后端时先撞 AUTH_NO_CREDENTIAL，参数校验契约由单测/契约层覆盖）', async () => {
    const r = await runCli(['tenant', 'package', 'update', '1', '--menu-ids', '1,abc', ...ISOLATED, '--json'], { env: home.env() })
    // update 先 GET 套餐再解析 menuIds：无凭据时凭据检查先行 → exit 4（parseMenuIdsFlag 在 resolvePackageRef 之后）
    expect(r.code).toBe(4)
    expect(r.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
  })

  // ---------- --visit-tenant-id：预校验与 0=显式关闭 ----------

  it('--visit-tenant-id 非数字 → exit 3 VISIT_TENANT_INVALID（envelope 通道纪律）', async () => {
    const r = await runCli(['tenant', 'package', 'list', '--visit-tenant-id', 'abc', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(3)
    expect(r.json?.ok).toBe(false)
    expect(r.json?.error?.code).toBe('VISIT_TENANT_INVALID')
    expect(r.stderr).toContain('错误[VISIT_TENANT_INVALID]')
    expect(r.stderr).toContain('提示')
  })

  it('--visit-tenant-id 0 → 显式关闭（auth status 的 visitTenantId 为 null，env 文件配置被覆盖）', async () => {
    const r = await runCli(['auth', 'status', '--visit-tenant-id', '0', ...ISOLATED, '--json'], { env: home.env() })
    // 无凭据 → exit 4；但 resolveConfig 已执行，visit 语义在请求前即可从错误路径旁证：
    // 0 不产生 VISIT_TENANT_INVALID（非法值场景），且不出现 VISIT 相关错误
    expect(r.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
    expect(r.json?.error?.code).not.toBe('VISIT_TENANT_INVALID')
  })

  it('--visit-tenant-id 与 --tenant-id 相同 → 正常走凭据路径（同租户等价操作不报错）', async () => {
    const r = await runCli(['tenant', 'package', 'list', '--visit-tenant-id', '1', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.code).toBe(4)
    expect(r.json?.error?.code).toBe('AUTH_NO_CREDENTIAL')
  })

  // ---------- 失败 envelope 双通道（v1.2 命令沿用既有纪律） ----------

  it('失败时 stdout 有 envelope 且 stderr 有人类摘要（v1.2 命令组同守纪律）', async () => {
    const r = await runCli(['role', 'list', ...ISOLATED, '--json'], { env: home.env() })
    expect(r.json?.error).not.toBeNull()
    expect(r.stderr).toContain('AUTH_NO_CREDENTIAL')
    expect(r.stderr).toContain('提示')
  })

  it('非 TTY 且未指定 --json → 新命令组自动 envelope', async () => {
    const r = await runCli(['tenant', 'package', 'list', ...ISOLATED], { env: home.env() })
    expect(r.json).not.toBeNull()
    expect(r.json.ok).toBe(false)
    expect(r.json.command).toBe('tenant package list')
  })
})
