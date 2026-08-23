import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import { fieldTable } from './dict.js'
import { createConfigApi, ConfigVO, CliError } from '@yudao-cli/core'

function getGlobalOpts(cmd: { parent?: unknown }): GlobalOpts {
  let node: unknown = cmd
  while (node) {
    const opts = (node as { parent?: unknown; opts?: () => GlobalOpts }).opts?.()
    if (opts && 'profile' in opts) return opts
    node = (node as { parent?: unknown }).parent
  }
  return {}
}

function rendererFor(cmd: { parent?: unknown }, command: string, version: string): Renderer {
  const g = getGlobalOpts(cmd)
  return new Renderer({
    command,
    meta: { version, profile: g.profile ?? 'local' },
    jsonMode: shouldJson(g),
    verbose: !!g.verbose,
    quiet: !!g.quiet
  })
}

/** config 位置参数：数字 → id；否则视为 key */
async function resolveConfigRef(
  api: ReturnType<typeof createConfigApi>,
  ref: string
): Promise<{ by: 'id' | 'key'; id?: number; key?: string }> {
  if (/^\d+$/.test(ref)) return { by: 'id', id: Number(ref) }
  return { by: 'key', key: ref }
}

export function registerConfigCommand(program: Command, version: string): void {
  const config = program.command('config').description('参数配置管理（infra/config）')

  config
    .command('list')
    .description('参数配置列表（分页）')
    .option('--name <keyword>', '按名称过滤（透传后端）')
    .option('--key <keyword>', '按键名过滤（透传后端）')
    .option('--type <builtin|custom>', '按类型过滤（builtin=系统内置 custom=自定义）')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '20')
    .action(async (opts, cmd) => {
      const renderer = rendererFor(cmd, 'config list', version)
      try {
        const api = createConfigApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const data = await api.page({
          pageNo: Number(opts.pageNo),
          pageSize: Number(opts.pageSize),
          name: opts.name,
          key: opts.key,
          type: opts.type !== undefined ? (opts.type === 'builtin' ? 1 : 2) : undefined
        })
        process.exitCode = renderer.ok(data, (d) => {
          const rows = d.list.map(
            (c) => `${c.id}\t${c.key}\t${String(c.value).slice(0, 40)}\t${c.type === 1 ? '内置' : '自定义'}\t${c.name ?? ''}`
          )
          return [`ID\tKEY\tVALUE\tTYPE\tNAME（共 ${d.total} 条）`, ...rows].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  config
    .command('get <key|id>')
    .description('参数详情（key 时走 get-value-by-key；人类模式输出裸值便于 $(...) 嵌套）')
    .action(async (ref, _opts, cmd) => {
      const renderer = rendererFor(cmd, 'config get', version)
      try {
        const api = createConfigApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const refInfo = await resolveConfigRef(api, ref)
        if (refInfo.by === 'key') {
          const value = await api.getValueByKey(refInfo.key!)
          // 人类模式裸值（DESIGN.md §4.5）；json 模式 { key, value }
          process.exitCode = renderer.ok({ key: refInfo.key, value }, (d) => `${d.value}\n`)
        } else {
          const data = await api.get(refInfo.id!)
          process.exitCode = renderer.ok(data, (d) => fieldTable(d as unknown as Record<string, unknown>))
        }
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  config
    .command('set <key> <value>')
    .description('新建或更新参数（upsert：key 已存在则 update）')
    .option('--name <n>', '名称（新建时使用）')
    .option('--category <c>', '分类（新建时使用）')
    .option('--visible', '可见（默认）', true)
    .option('--no-visible', '隐藏')
    .option('--remark <r>', '备注')
    .action(async (key, value, opts, cmd) => {
      const renderer = rendererFor(cmd, 'config set', version)
      try {
        const api = createConfigApi(buildApiClient(getGlobalOpts(cmd), renderer))
        // upsert 探测：page 的 key 是模糊匹配，仅当精确命中才走 update；查不到不算错误（新建路径）
        let existing: ConfigVO | undefined
        try {
          existing = await searchExact(api, key)
        } catch (err) {
          if (!(err instanceof CliError && err.code === 'CONFIG_NOT_FOUND')) throw err
          existing = undefined
        }
        if (existing?.id !== undefined) {
          const merged: ConfigVO = {
            ...existing,
            value,
            ...(opts.remark !== undefined ? { remark: opts.remark } : {}),
            ...(opts.visible === false ? { visible: false } : {})
          }
          await api.update(merged)
          process.exitCode = renderer.ok({ action: 'updated', ...merged }, (d) => `已更新参数 ${d.key} = ${d.value}\n`)
        } else {
          const vo: ConfigVO = {
            key,
            value,
            name: opts.name ?? key,
            category: opts.category ?? '业务',
            visible: opts.visible !== false,
            remark: opts.remark ?? '',
            type: 2
          }
          const id = await api.create(vo)
          process.exitCode = renderer.ok({ action: 'created', id, ...vo }, (d) => `已创建参数 id=${d.id} ${d.key} = ${d.value}\n`)
        }
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  config
    .command('delete <id|key>')
    .description('删除参数（key 时先查再删；系统内置 type=1 默认拒绝，--force 才删）')
    .option('--force', '允许删除系统内置参数')
    .action(async (ref, opts, cmd) => {
      const renderer = rendererFor(cmd, 'config delete', version)
      try {
        const api = createConfigApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const refInfo = await resolveConfigRef(api, ref)
        let vo: ConfigVO
        if (refInfo.by === 'key') {
          vo = await searchExact(api, refInfo.key!)
          if (vo.id === undefined) throw new CliError('CONFIG_NOT_FOUND', `参数不存在: key=${refInfo.key}`, { key: refInfo.key ?? '' })
        } else {
          vo = await api.get(refInfo.id!)
        }
        if (vo.type === 1 && !opts.force) {
          throw new CliError('UPSTREAM_BUSINESS', `参数 ${vo.key} 是系统内置（type=1），默认拒绝删除`, { key: vo.key ?? '' })
        }
        await api.remove(vo.id!)
        process.exitCode = renderer.ok({ id: vo.id, key: vo.key, deleted: true }, (d) => `已删除参数 ${d.key}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

/** page 的 key 参数是模糊匹配，需要精确确认 */
async function searchExact(api: ReturnType<typeof createConfigApi>, key: string): Promise<ConfigVO> {
  const page = await api.page({ pageNo: 1, pageSize: 50, key })
  const hit = page.list.find((c) => c.key === key)
  if (!hit) throw new CliError('CONFIG_NOT_FOUND', `参数不存在: key=${key}`, { key })
  return hit
}
