import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import {
  createTenantApi,
  createTenantPackageApi,
  parseExpireTime,
  validateUsername,
  validatePassword,
  TenantVO,
  CliError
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

function fmtTime(ms: number | undefined): string {
  return ms ? new Date(ms).toISOString() : ''
}

/** 租户 <id|name> 解析：纯数字→id 直查；否则 get-id-by-name（A9 实测：查无返回 code=0 + data:null） */
async function resolveTenantRef(ref: string, api: ReturnType<typeof createTenantApi>): Promise<TenantVO> {
  if (/^\d+$/.test(ref)) {
    const vo = await api.get(Number(ref))
    if (!vo || vo.id === undefined) throw new CliError('TENANT_NOT_FOUND', `租户不存在: id=${ref}`, { ref })
    return vo
  }
  const id = await api.getIdByName(ref)
  if (id === null || id === undefined) throw new CliError('TENANT_NOT_FOUND', `租户不存在: name=${ref}`, { ref })
  const vo = await api.get(id)
  if (!vo || vo.id === undefined) throw new CliError('TENANT_NOT_FOUND', `租户不存在: name=${ref}`, { ref })
  return vo
}

/** 套餐 <id|name> 解析（create/update --package 用） */
async function resolvePackageId(
  ref: string,
  api: ReturnType<typeof createTenantPackageApi>
): Promise<number> {
  if (/^\d+$/.test(ref)) return Number(ref)
  const all = await api.simpleList()
  const hits = all.filter((p) => p.name === ref)
  if (hits.length === 0) throw new CliError('TENANT_PACKAGE_NOT_FOUND', `套餐不存在: name=${ref}`, { ref })
  if (hits.length > 1) throw new CliError('TENANT_PACKAGE_AMBIGUOUS', `"${ref}" 匹配到 ${hits.length} 个套餐`, { ref, n: hits.length })
  return hits[0].id
}

/** 系统租户保护（后端禁止 update/delete，CLI 前置拦截给出更可执行提示） */
function assertNotSystemTenant(vo: TenantVO): void {
  if (vo.packageId === 0) {
    throw new CliError('TENANT_IS_SYSTEM', `租户 ${vo.id}（${vo.name}）是系统租户（packageId=0）`, { id: vo.id })
  }
}

/** 密码收集三形态：flag > stdin > TTY 交互；非 TTY 无来源 → exit 2（表单必填，区别于 auth 的 exit 4） */
async function collectPassword(opts: { password?: string; passwordStdin?: boolean }, what: string): Promise<string> {
  if (opts.password !== undefined) return opts.password
  if (opts.passwordStdin) {
    const line = await readStdinLine()
    if (line) return line
    throw new CliError('USAGE_INVALID', `--password-stdin 未读到密码（stdin 为空）`, { detail: `${what} 密码缺失` })
  }
  if (process.stdin.isTTY) {
    process.stderr.write(`${what} 密码: `)
    const line = await readStdinLine()
    if (line) return line
  }
  throw new CliError('USAGE_INVALID', `${what} 缺少密码（非 TTY 不会提示输入）。用 -p <pwd> 或 --password-stdin`, {
    detail: `${what} 密码缺失`
  })
}

async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8').trim()
}

export function registerTenantCrudCommand(parentTenant: Command, version: string): void {
  const tenant = parentTenant

  tenant
    .command('list')
    .description('租户列表（分页；--all 走 simple-list 免权限）')
    .option('--name <keyword>', '按名称过滤（透传后端）')
    .option('--status <enable|disable>', '按状态过滤')
    .option('--all', '全量（simple-list，仅 id+name）')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '20')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant list',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const api = createTenantApi(client)
        if (opts.all) {
          const simple = await api.simpleList()
          process.exitCode = renderer.ok(simple, (data) => {
            const rows = data.map((t) => `${t.id}\t${t.name}`)
            return [`ID\tNAME`, ...rows].join('\n') + '\n'
          })
          return
        }
        const page = await api.page({
          pageNo: Number(opts.pageNo),
          pageSize: Number(opts.pageSize),
          name: opts.name,
          status: parseStatus(opts.status)
        })
        // PACKAGE 列：套餐 simple-list 映射（免权限，一次请求）
        const pkgs = await createTenantPackageApi(client).simpleList()
        const pkgName = new Map(pkgs.map((p) => [p.id, p.name]))
        const data = {
          list: page.list.map((t) => ({ ...t, packageName: t.packageId === 0 ? '(系统租户)' : (pkgName.get(t.packageId) ?? `#${t.packageId}`) })),
          total: page.total
        }
        process.exitCode = renderer.ok(data, (d) => {
          const header = `ID\tNAME\tPACKAGE\tSTATUS\tEXPIRE`
          const rows = d.list.map(
            (t) => `${t.id}\t${t.name}\t${t.packageName}\t${t.status === 0 ? 'enable' : 'disable'}\t${fmtTime(t.expireTime).slice(0, 10)}`
          )
          return [header, ...rows, `(共 ${d.total} 条)`].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  tenant
    .command('get <id|name>')
    .description('租户详情（packageName 为 CLI 附加字段）')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant get',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const vo = await resolveTenantRef(ref, createTenantApi(client))
        const pkgs = await createTenantPackageApi(client).simpleList()
        const packageName = vo.packageId === 0 ? '(系统租户)' : (pkgs.find((p) => p.id === vo.packageId)?.name ?? `#${vo.packageId}`)
        const data = { ...vo, packageName }
        process.exitCode = renderer.ok(data, (d) => {
          const rows: [string, string][] = [
            ['id', String(d.id)],
            ['name', d.name],
            ['package', `${d.packageName} (id=${d.packageId})`],
            ['status', d.status === 0 ? 'enable' : 'disable'],
            ['expireTime', fmtTime(d.expireTime)],
            ['accountCount', String(d.accountCount)],
            ['contactName', d.contactName ?? ''],
            ['contactMobile', d.contactMobile ?? ''],
            ['websites', (d.websites ?? []).join(', ')],
            ['createTime', fmtTime(d.createTime)]
          ]
          return rows.map(([k, v]) => `${k.padEnd(15)}${v}`).join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  tenant
    .command('create')
    .description('新建租户（后端级联创建 tenant_admin 角色与管理员用户）')
    .requiredOption('--name <n>', '租户名（必填）')
    .requiredOption('--package <id|name>', '套餐（必填；name 经 simple-list 解析）')
    .requiredOption('--expire-time <time>', '过期时间（必填；2027-12-31 / +30d / 毫秒时间戳）')
    .requiredOption('--account-count <n>', '账号额度（必填）')
    .requiredOption('--username <u>', '租户管理员用户名（必填；4-30 位字母数字）')
    .option('-p, --password <pwd>', '管理员密码（4-16 位；会进 shell 历史，推荐 --password-stdin）')
    .option('--password-stdin', '从 stdin 读密码')
    .option('--contact <n>', '联系人')
    .option('--mobile <m>', '联系手机')
    .option('--websites <a,b>', '绑定域名（逗号分隔）')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--dry-run', '校验并打印将要提交的 body，不落库')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant create',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const packageId = await resolvePackageId(opts.package, createTenantPackageApi(client))
        const expireTime = parseExpireTime(opts.expireTime)
        validateUsername(opts.username)
        const password = await collectPassword(opts, '租户管理员')
        validatePassword(password)
        const body = {
          name: opts.name,
          contactName: opts.contact ?? '',
          contactMobile: opts.mobile ?? '',
          status: parseStatus(opts.status) ?? 0,
          websites: opts.websites !== undefined ? String(opts.websites).split(',').map((s) => s.trim()).filter(Boolean) : [],
          packageId,
          expireTime,
          accountCount: Number(opts.accountCount),
          username: opts.username,
          password
        }
        if (opts.dryRun) {
          const { password: _pw, ...bodySafe } = body
          process.exitCode = renderer.ok({ dryRun: true, body: bodySafe }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        const newId = await createTenantApi(client).create(body)
        const vo = await createTenantApi(client).get(newId)
        process.exitCode = renderer.ok(vo, (d) => {
          const lines = [
            `已创建租户 id=${d.id} name=${d.name}（套餐 id=${d.packageId}）`,
            `后端已同步创建管理员用户 ${opts.username} 与角色 tenant_admin（菜单=套餐）`
          ]
          return lines.join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  tenant
    .command('update <id|name>')
    .description('更新租户（--package 变化即换套餐——后端级联重置角色菜单；不提供 username/password）')
    .option('--name <n>', '改名')
    .option('--package <id|name>', '换套餐')
    .option('--contact <n>', '联系人')
    .option('--mobile <m>', '联系手机')
    .option('--expire-time <time>', '过期时间（三形态）')
    .option('--account-count <n>', '账号额度')
    .option('--websites <a,b>', '绑定域名（逗号分隔）')
    .option('--status <enable|disable>', '状态')
    .option('--dry-run', '打印将提交的 body 与换套餐级联提示，不落库')
    .action(async (ref, opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant update',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const tenantApi = createTenantApi(client)
        const current = await resolveTenantRef(ref, tenantApi)
        assertNotSystemTenant(current)

        // 补丁语义：未传的必填字段回填现值（后端 SaveReqVO 要求 name/contactName/packageId/expireTime/accountCount 必填）
        const body: Record<string, unknown> = {
          id: current.id,
          name: current.name,
          contactName: current.contactName ?? '',
          contactMobile: current.contactMobile ?? '',
          packageId: current.packageId,
          expireTime: current.expireTime,
          accountCount: current.accountCount,
          status: current.status,
          websites: current.websites ?? []
        }
        if (opts.name !== undefined) body.name = opts.name
        if (opts.contact !== undefined) body.contactName = opts.contact
        if (opts.mobile !== undefined) body.contactMobile = opts.mobile
        if (opts.expireTime !== undefined) body.expireTime = parseExpireTime(opts.expireTime)
        if (opts.accountCount !== undefined) body.accountCount = Number(opts.accountCount)
        if (opts.websites !== undefined)
          body.websites = String(opts.websites)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        if (opts.status !== undefined) body.status = parseStatus(opts.status)

        // 换套餐：后端级联重置角色菜单（tenant_admin=新套餐全集，普通角色取交集）
        let packageChanged = false
        if (opts.package !== undefined) {
          const newPkgId = await resolvePackageId(opts.package, createTenantPackageApi(client))
          body.packageId = newPkgId
          packageChanged = newPkgId !== current.packageId
        }

        if (opts.dryRun) {
          const data = { dryRun: true, body, packageChanged }
          process.exitCode = renderer.ok(data, (d) => {
            const lines = [`(dry-run) 租户 id=${current.id} ${current.name}`, `将提交: ${JSON.stringify(d.body)}`]
            if (d.packageChanged) lines.push('换套餐级联: tenant_admin 角色菜单将重置为新套餐；普通角色与新套餐取交集（只删不增）')
            return lines.join('\n') + '\n'
          })
          return
        }

        if (packageChanged) {
          renderer.warn(
            'TENANT_PACKAGE_CHANGED',
            `套餐已变更（${current.packageId} → ${body.packageId}），该租户的 tenant_admin 角色菜单已被后端重置为新套餐；普通角色与新套餐取交集（只删不增）`
          )
        }
        await tenantApi.update(body as unknown as Parameters<typeof tenantApi.update>[0])
        const after = await tenantApi.get(current.id)
        process.exitCode = renderer.ok(
          { ...after, packageChanged },
          (d) => `已更新租户 id=${d.id} name=${d.name}${d.packageChanged ? '（套餐已变更，角色菜单已级联重置）' : ''}\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  tenant
    .command('delete <id|name>')
    .description('删除租户（系统租户拒绝；后端级联清理管理员用户与 tenant_admin 角色）')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'tenant delete',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const client = buildApiClient(g, renderer)
        const tenantApi = createTenantApi(client)
        const current = await resolveTenantRef(ref, tenantApi)
        assertNotSystemTenant(current)
        await tenantApi.remove(current.id)
        process.exitCode = renderer.ok(
          { id: current.id, name: current.name, deleted: true },
          (d) => `已删除租户 id=${d.id} ${d.name}（后端已级联清理其管理员用户与 tenant_admin 角色）\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}
