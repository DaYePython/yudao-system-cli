import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import {
  createMenuApi,
  MenuVO,
  MenuType,
  MENU_TYPE_CODES,
  resolveParent,
  buildMenuTree,
  renderTree,
  validateMenuFields,
  normalizePath,
  MenuNode,
  CliError
} from '@yudao-cli/core'
import { parseNdjson, Envelope, successEnvelope, failureEnvelope } from '@yudao-cli/shared'
import { readFileSync } from 'node:fs'

function parseMenuType(value: string): MenuType {
  if (value === 'dir' || value === 'menu' || value === 'button') return value
  throw new InvalidArgumentErrorImpl(`菜单类型必须是 dir|menu|button，收到: ${value}`)
}

class InvalidArgumentErrorImpl extends Error {}

function getGlobalOpts(cmd: { parent?: unknown }): GlobalOpts {
  let node: unknown = cmd
  while (node) {
    const opts = (node as { parent?: unknown; opts?: () => GlobalOpts }).opts?.()
    if (opts && 'profile' in opts) return opts
    node = (node as { parent?: unknown }).parent
  }
  return {}
}

function requireId(value: string | undefined, what: string): number {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new CliError('USAGE_INVALID', `${what} 需要一个数字 id，收到: ${value ?? '(空)'}`, { detail: `${what} 非法` })
  }
  return Number(value)
}

function menuToTypeLabel(t: number): string {
  return t === 1 ? 'dir' : t === 2 ? 'menu' : 'button'
}

export function registerMenuCommand(program: Command, version: string): void {
  const menu = program.command('menu').description('菜单管理（层级：根级 parentId=0；父级用 --parent id|/path|name 指定）')

  menu
    .command('list')
    .description('菜单全量列表（非分页）')
    .option('--name <keyword>', '按名称模糊过滤（透传后端）')
    .option('--status <enable|disable>', '按状态过滤（透传后端）')
    .option('--type <dir|menu|button>', '按类型过滤（CLI 侧）')
    .option('--parent <id|path|name>', '只看某父级下的子菜单（CLI 侧；父级同样智能解析）')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'menu list',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const api = createMenuApi(buildApiClient(g, renderer))
        renderer.log('获取菜单全量列表…')
        const status = opts.status !== undefined ? (opts.status === 'enable' ? 0 : 1) : undefined
        let list = await api.list({ name: opts.name, status })
        if (opts.parent !== undefined) {
          const parentId = resolveParent(opts.parent, list)
          list = list.filter((m) => m.parentId === parentId)
        }
        if (opts.type !== undefined) {
          const code = MENU_TYPE_CODES[parseMenuType(opts.type)]
          list = list.filter((m) => m.type === code)
        }
        process.exitCode = renderer.ok(list, (data) => {
          const header = `ID\t类型\t名称\t\tpath/permission\t\tsort`
          const rows = data.map(
            (m) => `${m.id}\t${menuToTypeLabel(m.type)}\t${m.name}\t${m.type === 3 ? (m.permission ?? '') : (m.path ?? '')}\t${m.sort ?? 0}`
          )
          return [header, ...rows].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  menu
    .command('tree')
    .description('菜单树（parentId=0 为根）')
    .option('--type <dir|menu|button>', '过滤某类型节点（保留祖先链）')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'menu tree',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const api = createMenuApi(buildApiClient(g, renderer))
        const all = await api.list()
        let filtered = all
        if (opts.type !== undefined) {
          const code = MENU_TYPE_CODES[parseMenuType(opts.type)]
          // 保留命中节点及其祖先链
          const keep = new Set<number>()
          const byId = new Map(all.map((m) => [m.id!, m]))
          for (const m of all) {
            if (m.type === code) {
              let cur: MenuVO | undefined = m
              while (cur) {
                keep.add(cur.id!)
                cur = cur.parentId ? byId.get(cur.parentId) : undefined
              }
            }
          }
          filtered = all.filter((m) => keep.has(m.id!))
        }
        const tree = buildMenuTree(filtered)
        process.exitCode = renderer.ok(tree, (data) => {
          const lines = renderTree(data as MenuNode[])
          return lines.join('\n') + (lines.length > 0 ? '\n' : '')
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  menu
    .command('get <id>')
    .description('菜单详情（完整 MenuVO）')
    .action(async (idStr, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'menu get',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const id = requireId(idStr, '<id>')
        const data = await createMenuApi(buildApiClient(g, renderer)).get(id)
        process.exitCode = renderer.ok(data, (d) => {
          const rows: [string, string][] = [
            ['id', String(d.id)],
            ['name', d.name],
            ['type', `${d.type} (${menuToTypeLabel(d.type)})`],
            ['parentId', String(d.parentId)],
            ['sort', String(d.sort ?? 0)],
            ['path', d.path ?? ''],
            ['icon', d.icon ?? ''],
            ['component', d.component ?? ''],
            ['componentName', d.componentName ?? ''],
            ['permission', d.permission ?? ''],
            ['status', String(d.status ?? 0)],
            ['visible', String(d.visible ?? true)],
            ['keepAlive', String(d.keepAlive ?? true)],
            ['alwaysShow', String(d.alwaysShow ?? false)],
            ['createTime', d.createTime ? new Date(d.createTime).toISOString() : '']
          ]
          return rows.map(([k, v]) => `${k.padEnd(15)}${v}`).join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  const createCmd = menu.command('create').description('新建菜单（父级智能解析：--parent id|/path|name，缺省或 0 为根级）')
  registerMenuFields(createCmd, true)
  createCmd.action(async (opts, cmd) => {
    const g = getGlobalOpts(cmd)
    const renderer = new Renderer({
      command: 'menu create',
      meta: { version, profile: g.profile ?? 'local' },
      jsonMode: shouldJson(g),
      verbose: !!g.verbose,
      quiet: !!g.quiet
    })
    try {
      const api = createMenuApi(buildApiClient(g, renderer))

      // 批量：--from-file NDJSON（DESIGN.md §5.4）
      if (opts.fromFile !== undefined) {
        process.exitCode = await batchCreate(api, opts, renderer, version, g)
        return
      }

      const type = parseMenuType(opts.type ?? '')
      const vo = buildMenuVO(opts, type)
      const all = await api.list()
      vo.parentId = resolveParent(opts.parent, all)
      applyPathNormalization(vo, renderer)
      validateMenuFields(type, vo)
      if (opts.dryRun) {
        process.exitCode = renderer.ok({ dryRun: true, body: vo }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
        return
      }
      const newId = await api.create(vo)
      const created = await api.get(newId)
      process.exitCode = renderer.ok(
        created,
        (d) => `已创建菜单 id=${d.id} name=${d.name} type=${menuToTypeLabel(d.type)} parentId=${d.parentId}\n`
      )
    } catch (err) {
      process.exitCode = renderer.fail(err)
    }
  })

  const updateCmd = menu.command('update <id>').description('更新菜单（补丁语义：只传要改的 flag；--from-file 为全量替换）')
  registerMenuFields(updateCmd, false)
  updateCmd.action(async (idStr, opts, cmd) => {
    const g = getGlobalOpts(cmd)
    const renderer = new Renderer({
      command: 'menu update',
      meta: { version, profile: g.profile ?? 'local' },
      jsonMode: shouldJson(g),
      verbose: !!g.verbose,
      quiet: !!g.quiet
    })
    try {
      const id = requireId(idStr, '<id>')
      const api = createMenuApi(buildApiClient(g, renderer))
      const current = await api.get(id)

      if (opts.fromFile !== undefined) {
        const fileVo = JSON.parse(readFileSync(expandFile(opts.fromFile), 'utf-8')) as MenuVO
        fileVo.id = id
        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body: fileVo }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        await api.update(fileVo)
      } else {
        // 补丁：以 current 为底，覆盖显式传入的 flag
        const merged: MenuVO = { ...current }
        const patch = collectPatch(opts, current)
        Object.assign(merged, patch)
        if (opts.parent !== undefined) {
          const all = await api.list()
          merged.parentId = resolveParent(opts.parent, all)
        }
        applyPathNormalization(merged, renderer)
        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body: merged }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        await api.update(merged)
      }
      const after = await api.get(id)
      process.exitCode = renderer.ok(after, (d) => `已更新菜单 id=${d.id} name=${d.name}\n`)
    } catch (err) {
      process.exitCode = renderer.fail(err)
    }
  })

  menu
    .command('delete <id>')
    .description('删除菜单（前置子级检查；--force 递归删子级，非 TTY 需配 --yes）')
    .option('--force', '递归删除全部子级（自底向上）')
    .option('--yes', '跳过确认（非 TTY 下 --force 必需）')
    .action(async (idStr, opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'menu delete',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const id = requireId(idStr, '<id>')
        const api = createMenuApi(buildApiClient(g, renderer))
        const all = await api.list()
        const children = all.filter((m) => m.parentId === id)
        if (children.length > 0 && !opts.force) {
          throw new CliError('MENU_HAS_CHILDREN', `菜单 ${id} 下有 ${children.length} 个子菜单: ${children.map((c) => c.id).join(', ')}`, {
            id,
            n: children.length,
            ids: children.map((c) => c.id).join(', ')
          })
        }
        if (opts.force && !opts.yes && process.stdin.isTTY) {
          renderer.log(`将递归删除菜单 ${id} 及其 ${children.length} 个子级`)
        }
        if (opts.force && children.length > 0) {
          // 自底向上递归删
          const childIds = collectDescendants(id, all)
          for (const cid of childIds) {
            renderer.log(`删除子菜单 ${cid}…`)
            await api.remove(cid)
          }
        }
        await api.remove(id)
        process.exitCode = renderer.ok(
          { id, deleted: true, descendants: opts.force ? collectDescendants(id, all) : [] },
          (d) => `已删除菜单 ${d.id}\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

/** 收集全部后代 id（自底向上顺序：最深先删） */
function collectDescendants(rootId: number, all: MenuVO[]): number[] {
  const childrenOf = new Map<number, MenuVO[]>()
  for (const m of all) {
    const list = childrenOf.get(m.parentId) ?? []
    list.push(m)
    childrenOf.set(m.parentId, list)
  }
  const out: number[] = []
  const walk = (pid: number) => {
    for (const child of childrenOf.get(pid) ?? []) {
      walk(child.id!)
      out.push(child.id!)
    }
  }
  walk(rootId)
  return out
}

function registerMenuFields(cmd: Command, forCreate: boolean): void {
  cmd
    .option('--name <n>', '菜单名称')
    .option('--type <dir|menu|button>', '菜单类型（dir=1 menu=2 button=3）')
    .option('--parent <id|path|name|0>', '父级：id|/path|name 智能解析；0 或缺省为根级')
    .option('--sort <n>', '排序', undefined as unknown as string)
    .option('--path <p>', '路由地址（根级须以 / 开头，子级不得以 / 开头；CLI 自动纠正并 warning）')
    .option('--icon <icon>', '图标')
    .option('--component <c>', '组件地址（menu 必填，如 system/user/index）')
    .option('--component-name <cn>', '组件名字（如 SystemUser）')
    .option('--permission <p>', '权限标识（button 必填）')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--visible', '显示（默认）', true)
    .option('--no-visible', '隐藏')
    .option('--keep-alive', '缓存组件（默认）', true)
    .option('--no-keep-alive', '不缓存')
    .option('--always-show', '总是显示')
    .option('--no-always-show', '不总是显示（默认）')
    .option('--from-file <file>', '从 JSON/NDJSON 文件读（- 为 stdin；NDJSON 逐行 envelope）')
    .option('--dry-run', '校验并打印将要提交的 body，不落库')
  void forCreate
}

function expandFile(path: string): string {
  return path === '-' ? '/dev/stdin' : path
}

function buildMenuVO(opts: Record<string, unknown>, type: MenuType): MenuVO {
  const vo: MenuVO = {
    name: opts.name as string,
    type: MENU_TYPE_CODES[type],
    parentId: 0,
    permission: (opts.permission as string) ?? '',
    sort: opts.sort !== undefined ? Number(opts.sort) : 0,
    path: (opts.path as string) ?? '',
    icon: (opts.icon as string) ?? '',
    component: (opts.component as string) ?? '',
    componentName: (opts.componentName as string) ?? '',
    status: opts.status === 'disable' ? 1 : 0,
    visible: opts.visible !== false,
    keepAlive: opts.keepAlive !== false,
    alwaysShow: opts.alwaysShow === true
  }
  if (type === 'button') {
    // 按钮不需要路由/组件字段
    vo.path = ''
    vo.component = ''
    vo.componentName = ''
    vo.visible = undefined
    vo.keepAlive = undefined
    vo.alwaysShow = undefined
    vo.icon = ''
  }
  return vo
}

function collectPatch(opts: Record<string, unknown>, current: MenuVO): Partial<MenuVO> {
  const patch: Partial<MenuVO> = {}
  if (opts.name !== undefined) patch.name = opts.name as string
  if (opts.sort !== undefined) patch.sort = Number(opts.sort)
  if (opts.path !== undefined) patch.path = opts.path as string
  if (opts.icon !== undefined) patch.icon = opts.icon as string
  if (opts.component !== undefined) patch.component = opts.component as string
  if (opts.componentName !== undefined) patch.componentName = opts.componentName as string
  if (opts.permission !== undefined) patch.permission = opts.permission as string
  if (opts.status !== undefined) patch.status = opts.status === 'disable' ? 1 : 0
  if (opts.visible === false) patch.visible = false
  if (opts.keepAlive === false) patch.keepAlive = false
  if (opts.alwaysShow === true) patch.alwaysShow = true
  else if (opts.alwaysShow === false) patch.alwaysShow = false
  void current
  return patch
}

function applyPathNormalization(vo: MenuVO, renderer: Renderer): void {
  if (!vo.path) return
  const { path, fixed } = normalizePath(vo.path, vo.parentId)
  if (fixed) {
    renderer.warn('MENU_PATH_NORMALIZED', `path 已自动纠正: "${vo.path}" → "${path}"（根级须以 / 开头，子级不得以 / 开头）`)
    vo.path = path
  }
}

async function batchCreate(
  api: ReturnType<typeof createMenuApi>,
  opts: Record<string, unknown>,
  renderer: Renderer,
  version: string,
  g: GlobalOpts
): Promise<number> {
  const raw = opts.fromFile === '-' ? await readStdinAll() : readFileSync(opts.fromFile as string, 'utf-8')
  const parsed = parseNdjson(raw)
  if (!parsed.ok) {
    throw new CliError('TRANSFORM_INVALID_INPUT', `第 ${parsed.line} 行不是合法 JSON: ${parsed.snippet}`, {
      line: parsed.line,
      snippet: parsed.snippet
    })
  }
  renderer.log(`批量创建 ${parsed.records.length} 条…`)
  const all = await api.list()
  let failed = 0
  const results: (Envelope & { input?: unknown })[] = []
  for (const record of parsed.records) {
    const meta = { version, profile: g.profile ?? 'local', elapsedMs: 0 }
    let envelope: Envelope
    try {
      const vo = record as MenuVO
      const type = Object.entries(MENU_TYPE_CODES).find(([, code]) => code === vo.type)?.[0] as MenuType | undefined
      if (!type)
        throw new CliError('MENU_FIELD_REQUIRED', `记录缺少合法 type（1/2/3）: name=${vo.name}`, { type: String(vo.type), field: 'type' })
      vo.parentId = resolveParent(vo.parentId !== undefined && vo.parentId !== 0 ? String(vo.parentId) : '0', all)
      // NDJSON 记录未给的字段补默认值（后端要求 status 等必填）
      vo.name ??= ''
      vo.sort ??= 0
      vo.permission ??= ''
      vo.path ??= type === 'dir' || type === 'menu' ? '' : undefined
      vo.icon ??= type === 'button' ? '' : undefined
      vo.component ??= type === 'menu' ? '' : undefined
      vo.componentName ??= type === 'menu' ? '' : undefined
      vo.status ??= 0
      if (type !== 'button') {
        vo.visible ??= true
        vo.keepAlive ??= true
        vo.alwaysShow ??= false
      }
      validateMenuFields(type, vo)
      const newId = await api.create(vo)
      envelope = successEnvelope('menu create', { id: newId }, meta)
    } catch (err) {
      failed++
      const cliErr = err instanceof CliError ? err : new CliError('INTERNAL', String(err))
      envelope = failureEnvelope(
        'menu create',
        { code: cliErr.code, severity: cliErr.severity, message: cliErr.message, hint: cliErr.hint, retryable: cliErr.retryable },
        meta
      )
    }
    results.push({ ...envelope, input: record })
    renderer.ndjsonLine(envelope)
  }
  renderer.log(`完成 ${parsed.records.length}，成功 ${parsed.records.length - failed}，失败 ${failed}`)
  return failed > 0 ? 7 : 0
}

async function readStdinAll(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8')
}
