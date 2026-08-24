import type { Command } from 'commander'
import { readFileSync } from 'node:fs'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import { registerTenantCrudCommand } from './tenant-crud.js'
import {
  createTenantPackageApi,
  createMenuApi,
  createTenantApi,
  applyMenuSetOps,
  resolveMenuRef,
  describeMenuIds,
  buildMenuTree,
  renderTree,
  MenuVO,
  MenuNode,
  CliError,
  TenantPackageVO
} from '@yudao-cli/core'

function getGlobalOpts(cmd: { parent?: unknown }): GlobalOpts {
  let node: unknown = cmd
  while (node) {
    const opts = (node as { parent?: unknown; opts?: () => GlobalOpts }).opts?.()
    if (opts && 'profile' in opts) return opts
    node = (node as { parent?: unknown }).parent
  }
  return {}
}

function parseStatus(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  if (value === 'enable') return 0
  if (value === 'disable') return 1
  throw new CliError('USAGE_INVALID', `status 必须是 enable|disable，收到: ${value}`, { detail: 'status 非法' })
}

/** 位置参数 <id|name>：纯数字→id；否则 simple-list 按 name 精确匹配（歧义报错）。get 失败/空 → NOT_FOUND */
async function resolvePackageRef(ref: string, api: ReturnType<typeof createTenantPackageApi>): Promise<TenantPackageVO> {
  if (/^\d+$/.test(ref)) {
    let vo: TenantPackageVO
    try {
      vo = await api.get(Number(ref))
    } catch (err) {
      if (err instanceof CliError && err.code === 'UPSTREAM_BUSINESS') {
        throw new CliError('TENANT_PACKAGE_NOT_FOUND', `套餐不存在: id=${ref}`, { ref })
      }
      throw err
    }
    if (!vo || vo.id === undefined) throw new CliError('TENANT_PACKAGE_NOT_FOUND', `套餐不存在: id=${ref}`, { ref })
    return vo
  }
  const all = await api.simpleList()
  const hits = all.filter((p) => p.name === ref)
  if (hits.length === 0) throw new CliError('TENANT_PACKAGE_NOT_FOUND', `套餐不存在: name=${ref}`, { ref })
  if (hits.length > 1) {
    throw new CliError('TENANT_PACKAGE_AMBIGUOUS', `"${ref}" 匹配到 ${hits.length} 个套餐`, { ref, n: hits.length })
  }
  return api.get(hits[0].id)
}

/** 解析 --add-menu/--remove-menu 的 ref 列表（一次全量菜单请求，多个 ref 共用） */
async function resolveMenuRefs(refs: string[], allMenus: MenuVO[]): Promise<number[]> {
  return refs.map((r) => resolveMenuRef(r, allMenus))
}

/** 拉取绑定某套餐的租户（后端 page 无 packageId 过滤，CLI 全量翻页侧过滤——设计稿 §4.2/A15） */
async function fetchAffectedTenants(
  packageId: number,
  tenantApi: ReturnType<typeof createTenantApi>,
  renderer: Renderer
): Promise<{ id: number; name: string }[]> {
  renderer.log('拉取绑定租户（全量翻页侧过滤）…')
  const out: { id: number; name: string }[] = []
  let pageNo = 1
  for (;;) {
    const page = await tenantApi.page({ pageNo, pageSize: 100 })
    for (const t of page.list) {
      if (t.packageId === packageId) out.push({ id: t.id, name: t.name })
    }
    if (pageNo * 100 >= page.total) break
    pageNo++
  }
  return out
}

function parseMenuIdsFlag(value: string | undefined): number[] | undefined {
  if (value === undefined) return undefined
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map((s) => {
      if (!/^\d+$/.test(s)) throw new CliError('USAGE_INVALID', `--menu-ids 含非法 id: ${s}`, { detail: 'menu-ids 非法' })
      return Number(s)
    })
}

export function registerTenantCommand(program: Command, version: string): void {
  const tenant = program.command('tenant').description('租户体系：package 套餐管理（改 menuIds 级联所有绑定租户）/ 租户管理（create 级联建管理员）')

  // 租户本体五命令（tenant-crud.ts）
  registerTenantCrudCommand(tenant, version)

  // ==================== tenant package ====================
  const pkg = tenant.command('package').description('租户套餐管理（改 menuIds 会级联同步到所有绑定租户——先 --dry-run）')

  pkg
    .command('list')
    .description('套餐列表（分页；--all 走 simple-list 免权限仅 ENABLE）')
    .option('--name <keyword>', '按名称过滤（透传后端）')
    .option('--status <enable|disable>', '按状态过滤')
    .option('--all', '全量（simple-list，仅 ENABLE，不含 menuIds）')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '20')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant package list',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const api = createTenantPackageApi(buildApiClient(g, renderer))
        if (opts.all) {
          const simple = await api.simpleList()
          process.exitCode = renderer.ok(simple, (data) => {
            const rows = data.map((p) => `${p.id}\t${p.name}`)
            return [`ID\tNAME`, ...rows].join('\n') + '\n'
          })
          return
        }
        const status = parseStatus(opts.status)
        const page = await api.page({
          pageNo: Number(opts.pageNo),
          pageSize: Number(opts.pageSize),
          name: opts.name,
          status
        })
        const data = { list: page.list, total: page.total }
        process.exitCode = renderer.ok(data, (d) => {
          const header = `ID\tNAME\tSTATUS\tMENUS\tREMARK`
          const rows = d.list.map((p) => `${p.id}\t${p.name}\t${p.status === 0 ? 'enable' : 'disable'}\t${p.menuIds?.length ?? 0}\t${p.remark ?? ''}`)
          return [header, ...rows, `(共 ${d.total} 条)`].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  pkg
    .command('get <id|name>')
    .description('套餐详情（含菜单树视图）')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant package get',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const api = createTenantPackageApi(client)
        const pkgVo = await resolvePackageRef(ref, api)
        renderer.log('拉取菜单全量以渲染套餐菜单树…')
        const menus = await createMenuApi(client).simpleList()
        const idSet = new Set(pkgVo.menuIds ?? [])
        const inPkg = menus.filter((m) => m.id !== undefined && idSet.has(m.id))
        const tree = buildMenuTree(inPkg)
        const data = { ...pkgVo, menuTree: tree }
        process.exitCode = renderer.ok(data, (d) => {
          const rows: [string, string][] = [
            ['id', String(d.id)],
            ['name', d.name],
            ['status', d.status === 0 ? 'enable' : 'disable'],
            ['remark', d.remark ?? ''],
            ['menuIds', `${(d.menuIds ?? []).length} 个`]
          ]
          const lines = rows.map(([k, v]) => `${k.padEnd(10)}${v}`)
          lines.push('菜单树:')
          const treeLines = renderTree(d.menuTree as MenuNode[])
          lines.push(...(treeLines.length > 0 ? treeLines : ['  (空套餐)']))
          return lines.join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  pkg
    .command('create')
    .description('新建套餐（--add-menu 树勾选语义：目录=整棵子树+补祖先链；--menu-ids 原样集合）')
    .requiredOption('--name <n>', '套餐名称')
    .option('--add-menu <ref>', '加入菜单（可重复；ref=id|/path|name，目录展开整棵子树并补祖先链）', collect, [] as string[])
    .option('--remove-menu <ref>', '（create 一般不用；与 add 同一次调用时先 add 后 remove）', collect, [] as string[])
    .option('--menu-ids <id,id,...>', '全量模式：给定 id 集合原样提交（与 --add-menu 互斥）')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--remark <r>', '备注')
    .option('--from-file <file>', '完整 SaveReqVO JSON（- 为 stdin；全量语义，menuIds 原样提交）')
    .option('--dry-run', '校验并打印将要提交的 body，不落库')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant package create',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const api = createTenantPackageApi(client)
        const menuApi = createMenuApi(client)

        let body: { name: string; status: number; remark?: string; menuIds: number[] }
        if (opts.fromFile !== undefined) {
          const raw = opts.fromFile === '-' ? await readStdinAll() : readFileSync(opts.fromFile, 'utf-8')
          const parsed = JSON.parse(raw) as { name?: string; status?: number; remark?: string; menuIds?: number[] }
          if (!parsed.name) throw new CliError('USAGE_INVALID', '--from-file JSON 缺少 name', { detail: 'from-file 缺 name' })
          if (!Array.isArray(parsed.menuIds)) {
            throw new CliError('USAGE_INVALID', '--from-file JSON 缺少 menuIds 数组（空数组=显式空套餐，原样提交）', {
              detail: 'from-file 缺 menuIds'
            })
          }
          body = { name: parsed.name, status: parsed.status ?? 0, remark: parsed.remark, menuIds: parsed.menuIds }
        } else {
          const menuIdsFlag = parseMenuIdsFlag(opts.menuIds)
          if (menuIdsFlag !== undefined && (opts.addMenu.length > 0 || opts.removeMenu.length > 0)) {
            throw new CliError('USAGE_INVALID', '--menu-ids 与 --add-menu/--remove-menu 互斥（全量原样 vs 增量树勾选语义）', {
              detail: 'menu flags 互斥'
            })
          }
          let menuIds: number[]
          if (menuIdsFlag !== undefined) {
            menuIds = menuIdsFlag
          } else {
            renderer.log('解析菜单引用…')
            const all = await menuApi.simpleList()
            const addIds = await resolveMenuRefs(opts.addMenu as string[], all)
            const removeIds = await resolveMenuRefs(opts.removeMenu as string[], all)
            menuIds = applyMenuSetOps([], addIds, removeIds, all).menuIds
          }
          body = { name: opts.name, status: parseStatus(opts.status) ?? 0, remark: opts.remark, menuIds }
        }

        // 空集拦截（产品决策，A13 实测后端其实接受——设计稿 §4.2）：仅拦增量/全量 flags 路径
        if (opts.fromFile === undefined && body.menuIds.length === 0) {
          throw new CliError('TENANT_PACKAGE_MENUS_EMPTY', '菜单集合为空（未提供任何 --add-menu 或 --menu-ids 结果为空）')
        }

        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        const newId = await api.create(body)
        const created = await api.get(newId)
        process.exitCode = renderer.ok(created, (d) => `已创建套餐 id=${d.id} name=${d.name}（${(d.menuIds ?? []).length} 个菜单）\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  pkg
    .command('update <id|name>')
    .description('更新套餐（menuIds 变化级联所有绑定租户；不带 menu flags 只改元信息）')
    .option('--name <n>', '改名')
    .option('--add-menu <ref>', '加入菜单（可重复；目录=整棵子树+补祖先链）', collect, [] as string[])
    .option('--remove-menu <ref>', '移除菜单（可重复；子树收缩+祖先链收紧）', collect, [] as string[])
    .option('--menu-ids <id,id,...>', '全量模式：给定 id 集合原样替换（与 --add/--remove 互斥）')
    .option('--status <enable|disable>', '状态')
    .option('--remark <r>', '备注')
    .option('--from-file <file>', '完整 SaveReqVO JSON（全量语义，menuIds 原样提交；- 为 stdin）')
    .option('--dry-run', '打印 diff（增删菜单+受影响租户）与将提交的 body，不落库')
    .action(async (ref, opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant package update',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const api = createTenantPackageApi(client)
        const menuApi = createMenuApi(client)
        const tenantApi = createTenantApi(client)

        const current = await resolvePackageRef(ref, api)
        const oldMenuIds = current.menuIds ?? []

        let newMenuIds: number[] | undefined // undefined = 不动菜单（只改元信息）
        if (opts.fromFile !== undefined) {
          const raw = opts.fromFile === '-' ? await readStdinAll() : readFileSync(opts.fromFile, 'utf-8')
          const parsed = JSON.parse(raw) as { name?: string; status?: number; remark?: string; menuIds?: number[] }
          if (!Array.isArray(parsed.menuIds)) {
            throw new CliError('USAGE_INVALID', '--from-file JSON 缺少 menuIds 数组', { detail: 'from-file 缺 menuIds' })
          }
          newMenuIds = parsed.menuIds
        } else {
          const menuIdsFlag = parseMenuIdsFlag(opts.menuIds)
          if (menuIdsFlag !== undefined && (opts.addMenu.length > 0 || opts.removeMenu.length > 0)) {
            throw new CliError('USAGE_INVALID', '--menu-ids 与 --add-menu/--remove-menu 互斥（全量原样 vs 增量树勾选语义）', {
              detail: 'menu flags 互斥'
            })
          }
          if (menuIdsFlag !== undefined) {
            newMenuIds = menuIdsFlag
          } else if (opts.addMenu.length > 0 || opts.removeMenu.length > 0) {
            renderer.log('解析菜单引用…')
            const all = await menuApi.simpleList()
            const addIds = await resolveMenuRefs(opts.addMenu as string[], all)
            const removeIds = await resolveMenuRefs(opts.removeMenu as string[], all)
            const result = applyMenuSetOps(oldMenuIds, addIds, removeIds, all)
            newMenuIds = result.menuIds
            for (const anc of result.prunedAncestors) {
              const m = all.find((x) => x.id === anc)
              renderer.warn('MENU_ANCESTOR_PRUNED', `remove 连带移除了未点名的祖先目录: id=${anc} ${m?.name ?? ''}（其子树内已无选中菜单）`)
            }
          }
        }

        // 空集拦截（产品决策，仅增量/全量 flags 路径；--from-file 空数组是显式意图，放行）
        if (newMenuIds !== undefined && newMenuIds.length === 0 && opts.fromFile === undefined) {
          throw new CliError('TENANT_PACKAGE_MENUS_EMPTY', '菜单集合运算结果为空——清空套餐菜单几乎必然是误操作')
        }

        const body = {
          id: current.id,
          name: opts.name ?? current.name,
          status: parseStatus(opts.status) ?? current.status,
          remark: opts.remark !== undefined ? opts.remark : current.remark,
          menuIds: newMenuIds ?? oldMenuIds
        }

        const menusChanged = newMenuIds !== undefined && !setsEqual(newMenuIds, oldMenuIds)
        // 级联影响是本命令核心语义的一部分（设计稿 §4.2）：dry-run 与正式执行同构输出
        let affectedTenants: { id: number; name: string }[] = []
        let added: number[] = []
        let removed: number[] = []
        let allMenus: MenuVO[] = []
        if (menusChanged) {
          renderer.log('计算菜单变更…')
          allMenus = await menuApi.simpleList()
          const addedIds = (newMenuIds ?? []).filter((id) => !oldMenuIds.includes(id))
          const removedIds = oldMenuIds.filter((id) => !(newMenuIds ?? []).includes(id))
          added = addedIds.sort((a, b) => a - b)
          removed = removedIds.sort((a, b) => a - b)
          affectedTenants = await fetchAffectedTenants(current.id, tenantApi, renderer)
        }

        if (opts.dryRun) {
          const data = {
            dryRun: true,
            body,
            diff: { added: describeMenuIds(added, allMenus), removed: describeMenuIds(removed, allMenus) },
            affectedTenants
          }
          process.exitCode = renderer.ok(data, (d) => {
            const lines = [`(dry-run) 套餐 id=${d.body.id} ${d.body.name}`]
            lines.push(`将提交: ${JSON.stringify(d.body)}`)
            lines.push(`菜单变更: +${d.diff.added.length} / -${d.diff.removed.length}`)
            if (d.diff.added.length > 0) lines.push(`  新增: ${d.diff.added.map((e) => `${e.name}(id=${e.id})`).join(', ')}`)
            if (d.diff.removed.length > 0) lines.push(`  移除: ${d.diff.removed.map((e) => `${e.name}(id=${e.id})`).join(', ')}`)
            lines.push(
              d.affectedTenants.length > 0
                ? `级联影响: 将同步到 ${d.affectedTenants.length} 个绑定租户: ${d.affectedTenants.map((t) => `[${t.id}] ${t.name}`).join(', ')}`
                : '级联影响: 无绑定租户'
            )
            return lines.join('\n') + '\n'
          })
          return
        }

        // 幂等：diff 为空 → 不发 PUT（内容寻址跳过，设计稿 §5.4）
        const metaChanged =
          body.name !== current.name || body.status !== current.status || body.remark !== (current.remark ?? '')
        if (!menusChanged && !metaChanged) {
          renderer.warn('TENANT_PACKAGE_NO_CHANGE', '无任何变更（menuIds 与元信息均未变），已跳过提交')
          process.exitCode = renderer.ok(
            { id: current.id, name: current.name, menuIds: oldMenuIds, diff: { added: [], removed: [] }, affectedTenants: [], skipped: true },
            (d) => `套餐 id=${d.id} ${d.name} 无变更，已跳过提交\n`
          )
          return
        }

        await api.update(body)
        const after = await api.get(current.id)
        if (!setsEqual(after.menuIds ?? [], body.menuIds)) {
          renderer.warn(
            'UPSTREAM_WRITE_MISMATCH',
            `提交后回读与请求不一致（疑似并发写入）: 请求 ${body.menuIds.length} 个菜单，落库 ${(after.menuIds ?? []).length} 个`
          )
        }
        if (allMenus.length === 0) allMenus = await menuApi.simpleList()
        const data = {
          id: after.id,
          name: after.name,
          status: after.status,
          remark: after.remark ?? '',
          menuIds: after.menuIds ?? [],
          diff: {
            added: describeMenuIds(added, allMenus),
            removed: describeMenuIds(removed, allMenus)
          },
          affectedTenants
        }
        process.exitCode = renderer.ok(data, (d) => {
          const lines = [`已更新套餐 id=${d.id} ${d.name}`]
          if (menusChanged) {
            lines.push(`菜单变更: +${d.diff.added.length} / -${d.diff.removed.length}`)
            lines.push(
              d.affectedTenants.length > 0
                ? `已级联同步到 ${d.affectedTenants.length} 个租户: ${d.affectedTenants.map((t) => `[${t.id}] ${t.name}`).join(', ')}`
                : '无绑定租户受影响'
            )
          }
          return lines.join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  pkg
    .command('delete <id|name>')
    .description('删除套餐（被租户绑定时阻塞——后端硬约束，无 --force）')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant package delete',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const api = createTenantPackageApi(client)
        const current = await resolvePackageRef(ref, api)
        // 前置探测绑定租户，给出比后端 msg 更可执行的 hint（设计稿 §6.3）
        const affected = await fetchAffectedTenants(current.id, createTenantApi(client), renderer)
        if (affected.length > 0) {
          throw new CliError(
            'TENANT_PACKAGE_USED',
            `套餐 ${current.name} 仍被 ${affected.length} 个租户绑定: ${affected.map((t) => `[${t.id}] ${t.name}`).join(', ')}`,
            { name: current.name, n: affected.length, tenants: affected.map((t) => `${t.id}:${t.name}`).join(', ') }
          )
        }
        await api.remove(current.id)
        process.exitCode = renderer.ok({ id: current.id, name: current.name, deleted: true }, (d) => `已删除套餐 id=${d.id} ${d.name}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

/** commander 可重复 flag 收集器 */
function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function setsEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort((x, y) => x - y)
  const sb = [...b].sort((x, y) => x - y)
  return sa.every((v, i) => v === sb[i])
}

async function readStdinAll(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8')
}
