import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import { createDictApi, DictTypeVO, DictDataVO, PageResult, CliError } from '@yudao-cli/core'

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

/** dict type 位置参数：数字 → id；字符串 → type 标识（先查 simple-list 定位） */
async function resolveDictTypeId(api: ReturnType<typeof createDictApi>, ref: string): Promise<number> {
  if (/^\d+$/.test(ref)) return Number(ref)
  const all = await api.typeSimpleList()
  const hit = all.filter((t) => t.type === ref)
  if (hit.length === 0) throw new CliError('DICT_TYPE_NOT_FOUND', `字典类型不存在: ${ref}`, { ref })
  if (hit.length > 1)
    throw new CliError('UPSTREAM_BUSINESS', `字典类型标识重复: ${ref}（${hit.length} 条）`, { code: 'duplicate', msg: ref })
  return hit[0].id!
}

export function registerDictCommand(program: Command, version: string): void {
  const dict = program.command('dict').description('字典管理（type=类型 / data=数据，两实体）')

  const type = dict.command('type').description('字典类型管理')

  type
    .command('list')
    .description('字典类型列表（默认 page 前 100；--all 走 simple-list 全量）')
    .option('--name <keyword>', '按名称过滤（透传后端）')
    .option('--status <enable|disable>', '按状态过滤')
    .option('--all', '全量（simple-list）')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '100')
    .action(async (opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict type list', version)
      try {
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const status = opts.status !== undefined ? (opts.status === 'enable' ? 0 : 1) : undefined
        let data: DictTypeVO[] | PageResult<DictTypeVO>
        if (opts.all) data = await api.typeSimpleList()
        else data = await api.typePage({ pageNo: Number(opts.pageNo), pageSize: Number(opts.pageSize), name: opts.name, status })
        process.exitCode = renderer.ok(data, (d) => {
          const rows = (Array.isArray(d) ? d : d.list).map(
            (t) => `${t.id}\t${t.type}\t${t.name}\t${t.status === 0 ? '启用' : '禁用'}\t${t.remark ?? ''}`
          )
          return [`ID\tTYPE\tNAME\tSTATUS\tREMARK`, ...rows].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  type
    .command('get <id|type>')
    .description('字典类型详情（位置参数接受 id 或 type 字符串标识）')
    .action(async (ref, _opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict type get', version)
      try {
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const id = await resolveDictTypeId(api, ref)
        const data = await api.typeGet(id)
        process.exitCode = renderer.ok(data, (d) => fieldTable(d as unknown as Record<string, unknown>))
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  type
    .command('create')
    .description('新建字典类型')
    .requiredOption('--name <n>', '字典名称')
    .requiredOption('--type <t>', '类型标识（如 system_user_sex）')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--remark <r>', '备注')
    .option('--dry-run', '预演')
    .action(async (opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict type create', version)
      try {
        const vo: DictTypeVO = { name: opts.name, type: opts.type, status: opts.status === 'disable' ? 1 : 0, remark: opts.remark ?? '' }
        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body: vo }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body)}\n`)
          return
        }
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const id = await api.typeCreate(vo)
        process.exitCode = renderer.ok({ id, ...vo }, (d) => `已创建字典类型 id=${d.id} type=${d.type} name=${d.name}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  type
    .command('update <id|type>')
    .description('更新字典类型（补丁语义）')
    .option('--name <n>', '名称')
    .option('--status <enable|disable>', '状态')
    .option('--remark <r>', '备注')
    .action(async (ref, opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict type update', version)
      try {
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const id = await resolveDictTypeId(api, ref)
        const current = await api.typeGet(id)
        const merged: DictTypeVO = {
          ...current,
          ...(opts.name !== undefined ? { name: opts.name } : {}),
          ...(opts.status !== undefined ? { status: opts.status === 'disable' ? 1 : 0 } : {}),
          ...(opts.remark !== undefined ? { remark: opts.remark } : {})
        }
        await api.typeUpdate(merged)
        process.exitCode = renderer.ok(merged, (d) => `已更新字典类型 id=${d.id} type=${d.type}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  type
    .command('delete <id|type>')
    .description('删除字典类型（该类型下仍有数据时默认阻塞；--force 连带删除）')
    .option('--force', '先删该类型下全部数据再删类型')
    .action(async (ref, opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict type delete', version)
      try {
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const id = await resolveDictTypeId(api, ref)
        const typeRef = (await api.typeGet(id)).type
        const data = await api.dataListByType(typeRef)
        if (data.length > 0 && !opts.force) {
          throw new CliError('DICT_TYPE_HAS_DATA', `字典类型 ${typeRef} 下仍有 ${data.length} 条数据`, { type: typeRef, n: data.length })
        }
        if (opts.force && data.length > 0) {
          renderer.log(`连带删除 ${data.length} 条字典数据…`)
          for (const d of data) await api.dataRemove(d.id!)
        }
        await api.typeRemove(id)
        process.exitCode = renderer.ok(
          { id, type: typeRef, deletedData: data.length },
          (d) => `已删除字典类型 ${d.type}（连带数据 ${d.deletedData} 条）\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  const data = dict.command('data').description('字典数据管理（通过 dictType 关联类型）')

  data
    .command('list')
    .description('字典数据列表（--type 走专端点全量该类型；否则 page 分页）')
    .option('--type <dictType>', '按字典类型过滤')
    .option('--label <keyword>', '按标签过滤（透传后端）')
    .option('--status <enable|disable>', '按状态过滤')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '100')
    .action(async (opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict data list', version)
      try {
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const status = opts.status !== undefined ? (opts.status === 'enable' ? 0 : 1) : undefined
        let items: DictDataVO[]
        let total: number
        if (opts.type !== undefined) {
          items = await api.dataListByType(opts.type)
          total = items.length
        } else {
          const page = await api.dataPage({ pageNo: Number(opts.pageNo), pageSize: Number(opts.pageSize), label: opts.label, status })
          items = page.list
          total = page.total
        }
        process.exitCode = renderer.ok({ list: items, total }, (d) => {
          const rows = d.list.map((x) => `${x.id}\t${x.dictType}\t${x.label}\t${x.value}\t${x.sort ?? 0}\t${x.colorType ?? ''}`)
          return [`ID\tTYPE\tLABEL\tVALUE\tSORT\tCOLOR（共 ${d.total} 条）`, ...rows].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  data
    .command('get <id>')
    .description('字典数据详情')
    .action(async (idStr, _opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict data get', version)
      try {
        if (!/^\d+$/.test(idStr)) throw new CliError('USAGE_INVALID', '<id> 需要数字', { detail: 'id 非法' })
        const data = await createDictApi(buildApiClient(getGlobalOpts(cmd), renderer)).dataGet(Number(idStr))
        process.exitCode = renderer.ok(data, (d) => fieldTable(d as unknown as Record<string, unknown>))
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  data
    .command('create')
    .description('新建字典数据')
    .requiredOption('--type <dictType>', '所属字典类型标识')
    .requiredOption('--label <l>', '标签')
    .requiredOption('--value <v>', '值')
    .option('--sort <n>', '排序', '0')
    .option('--color <c>', '颜色（default|primary|success|warning|danger|info）')
    .option('--css-class <c>', 'CSS class')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--remark <r>', '备注')
    .option('--dry-run', '预演')
    .action(async (opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict data create', version)
      try {
        const vo: DictDataVO = {
          dictType: opts.type,
          label: opts.label,
          value: String(opts.value),
          sort: Number(opts.sort),
          colorType: opts.color ?? 'default',
          cssClass: opts.cssClass ?? '',
          status: opts.status === 'disable' ? 1 : 0,
          remark: opts.remark ?? ''
        }
        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body: vo }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body)}\n`)
          return
        }
        const id = await createDictApi(buildApiClient(getGlobalOpts(cmd), renderer)).dataCreate(vo)
        process.exitCode = renderer.ok({ id, ...vo }, (d) => `已创建字典数据 id=${d.id} ${d.dictType}/${d.label}=${d.value}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  data
    .command('update <id>')
    .description('更新字典数据（补丁语义）')
    .option('--label <l>', '标签')
    .option('--value <v>', '值')
    .option('--sort <n>', '排序')
    .option('--color <c>', '颜色')
    .option('--status <enable|disable>', '状态')
    .option('--remark <r>', '备注')
    .action(async (idStr, opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict data update', version)
      try {
        if (!/^\d+$/.test(idStr)) throw new CliError('USAGE_INVALID', '<id> 需要数字', { detail: 'id 非法' })
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        const current = await api.dataGet(Number(idStr))
        const merged: DictDataVO = {
          ...current,
          ...(opts.label !== undefined ? { label: opts.label } : {}),
          ...(opts.value !== undefined ? { value: String(opts.value) } : {}),
          ...(opts.sort !== undefined ? { sort: Number(opts.sort) } : {}),
          ...(opts.color !== undefined ? { colorType: opts.color } : {}),
          ...(opts.status !== undefined ? { status: opts.status === 'disable' ? 1 : 0 } : {}),
          ...(opts.remark !== undefined ? { remark: opts.remark } : {})
        }
        await api.dataUpdate(merged)
        process.exitCode = renderer.ok(merged, (d) => `已更新字典数据 id=${d.id}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  data
    .command('delete <id>')
    .description('删除字典数据')
    .action(async (idStr, _opts, cmd) => {
      const renderer = rendererFor(cmd, 'dict data delete', version)
      try {
        if (!/^\d+$/.test(idStr)) throw new CliError('USAGE_INVALID', '<id> 需要数字', { detail: 'id 非法' })
        const api = createDictApi(buildApiClient(getGlobalOpts(cmd), renderer))
        await api.dataRemove(Number(idStr))
        process.exitCode = renderer.ok({ id: Number(idStr), deleted: true }, (d) => `已删除字典数据 ${d.id}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

export function fieldTable(record: Record<string, unknown>): string {
  return (
    Object.entries(record)
      .map(([k, v]) => `${k.padEnd(15)}${v === null || v === undefined ? '' : String(v)}`)
      .join('\n') + '\n'
  )
}
