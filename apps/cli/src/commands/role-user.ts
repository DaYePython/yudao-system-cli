import type { Command } from 'commander'
import { Renderer } from '../render/renderer.js'
import { shouldJson, buildApiClient, GlobalOpts } from './auth.js'
import {
  createRoleApi,
  createUserApi,
  createPermissionApi,
  createMenuApi,
  applyMenuSetOps,
  resolveMenuRef,
  describeMenuIds,
  validateUsername,
  validatePassword,
  CliError,
  RoleVO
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

/** 角色 <id|name>：纯数字→id；否则 simple-list 按 name 匹配（多命中→歧义） */
async function resolveRoleRef(ref: string, api: ReturnType<typeof createRoleApi>): Promise<RoleVO> {
  if (/^\d+$/.test(ref)) {
    const vo = await api.get(Number(ref))
    if (!vo || vo.id === undefined) throw new CliError('ROLE_NOT_FOUND', `角色不存在: id=${ref}`, { ref })
    return vo
  }
  const all = await api.simpleList()
  const hits = all.filter((r) => r.name === ref)
  if (hits.length === 0) throw new CliError('ROLE_NOT_FOUND', `角色不存在: name=${ref}`, { ref })
  if (hits.length > 1) throw new CliError('ROLE_NAME_AMBIGUOUS', `"${ref}" 匹配到 ${hits.length} 个角色`, { ref, n: hits.length })
  return hits[0]
}

/** 用户 <id|username>：纯数字→id；否则 simple-list 按 username（后端唯一，无歧义分支） */
async function resolveUserId(ref: string, api: ReturnType<typeof createUserApi>): Promise<number> {
  if (/^\d+$/.test(ref)) {
    const vo = await api.get(Number(ref))
    if (!vo || vo.id === undefined) throw new CliError('USER_NOT_FOUND', `用户不存在: id=${ref}`, { ref })
    return vo.id
  }
  const all = await api.simpleList()
  const hit = all.find((u) => u.username === ref)
  if (!hit) throw new CliError('USER_NOT_FOUND', `用户不存在: username=${ref}`, { ref })
  return hit.id
}

function parseIds(value: string, flagName: string): number[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map((s) => {
      if (!/^\d+$/.test(s)) throw new CliError('USAGE_INVALID', `${flagName} 含非法 id: ${s}`, { detail: `${flagName} 非法` })
      return Number(s)
    })
}

async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8').trim()
}

export function registerRoleUserPermissionCommands(program: Command, version: string): void {
  // ==================== role ====================
  const role = program.command('role').description('角色管理（最小集：list/get/create；菜单分配走 permission）')

  role
    .command('list')
    .description('角色全量（simple-list 免权限；跨租户配 --visit-tenant-id）')
    .action(async (_opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'role list',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const data = await createRoleApi(buildApiClient(g, renderer)).simpleList()
        process.exitCode = renderer.ok(data, (list) => {
          const header = `ID\tNAME\tCODE\tSTATUS`
          const rows = list.map((r) => `${r.id}\t${r.name}\t${r.code ?? ''}\t${r.status === 0 ? 'enable' : 'disable'}`)
          return [header, ...rows].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  role
    .command('get <id|name>')
    .description('角色详情')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'role get',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const vo = await resolveRoleRef(ref, createRoleApi(buildApiClient(g, renderer)))
        process.exitCode = renderer.ok(vo, (d) => {
          const rows: [string, string][] = [
            ['id', String(d.id)],
            ['name', d.name],
            ['code', d.code ?? ''],
            ['sort', String(d.sort ?? 0)],
            ['status', d.status === 0 ? 'enable' : 'disable'],
            ['remark', d.remark ?? '']
          ]
          return rows.map(([k, v]) => `${k.padEnd(10)}${v}`).join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  role
    .command('create')
    .description('新建角色（不含菜单——创建后走 permission assign-role-menu 分配；跨租户配 --visit-tenant-id）')
    .requiredOption('--name <n>', '角色名')
    .requiredOption('--code <c>', '角色标识（唯一；如 report_viewer）')
    .option('--sort <n>', '排序', '0')
    .option('--status <enable|disable>', '状态（默认 enable）')
    .option('--remark <r>', '备注')
    .option('--dry-run', '打印将提交的 body，不落库')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'role create',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const body = {
          name: opts.name,
          code: opts.code,
          sort: Number(opts.sort),
          status: opts.status === 'disable' ? 1 : 0,
          remark: opts.remark ?? ''
        }
        if (opts.dryRun) {
          process.exitCode = renderer.ok({ dryRun: true, body }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        const newId = await createRoleApi(buildApiClient(g, renderer)).create(body)
        process.exitCode = renderer.ok({ id: newId, ...body }, (d) => `已创建角色 id=${d.id} ${d.name}（code=${d.code}）\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  // ==================== user ====================
  const user = program.command('user').description('用户管理（最小集：list/get/create；角色分配走 permission）')

  user
    .command('list')
    .description('用户列表（分页；跨租户配 --visit-tenant-id）')
    .option('--username <kw>', '按用户名过滤（透传后端）')
    .option('--page-no <n>', '页码', '1')
    .option('--page-size <n>', '页大小', '20')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'user list',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const page = await createUserApi(buildApiClient(g, renderer)).page({
          pageNo: Number(opts.pageNo),
          pageSize: Number(opts.pageSize),
          username: opts.username
        })
        const data = { list: page.list, total: page.total }
        process.exitCode = renderer.ok(data, (d) => {
          const header = `ID\tUSERNAME\tNICKNAME\tSTATUS`
          const rows = d.list.map((u) => `${u.id}\t${u.username ?? ''}\t${u.nickname ?? ''}\t${u.status === 0 ? 'enable' : 'disable'}`)
          return [header, ...rows, `(共 ${d.total} 条)`].join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  user
    .command('get <id|username>')
    .description('用户详情（跨租户配 --visit-tenant-id）')
    .action(async (ref, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'user get',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        const api = createUserApi(buildApiClient(g, renderer))
        const id = await resolveUserId(ref, api)
        const vo = await api.get(id)
        process.exitCode = renderer.ok(vo, (d) => {
          const rows: [string, string][] = [
            ['id', String(d.id)],
            ['username', d.username ?? ''],
            ['nickname', d.nickname ?? ''],
            ['status', d.status === 0 ? 'enable' : 'disable'],
            ['mobile', d.mobile ?? ''],
            ['email', d.email ?? ''],
            ['sex', d.sex !== undefined ? String(d.sex) : ''],
            ['deptId', d.deptId !== undefined ? String(d.deptId) : ''],
            ['remark', d.remark ?? '']
          ]
          return rows.map(([k, v]) => `${k.padEnd(10)}${v}`).join('\n') + '\n'
        })
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  user
    .command('create')
    .description('新建用户（不含角色分配——后端 create 不收 roleIds，走 permission assign-user-role）')
    .requiredOption('--username <u>', '用户名（4-30 位字母数字）')
    .requiredOption('--nickname <n>', '昵称')
    .option('-p, --password <pwd>', '密码（4-16 位；推荐 --password-stdin）')
    .option('--password-stdin', '从 stdin 读密码')
    .option('--mobile <m>', '手机号')
    .option('--email <e>', '邮箱')
    .option('--sex <1|2>', '性别（1=男 2=女，含义以字典 system_user_sex 为准）')
    .option('--dept <id>', '部门 id')
    .option('--posts <id,id>', '岗位 id（逗号分隔）')
    .option('--dry-run', '打印将提交的 body，不落库')
    .action(async (opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'user create',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        validateUsername(opts.username)
        let password = opts.password
        if (password === undefined) {
          if (opts.passwordStdin) {
            password = await readStdinLine()
            if (!password) throw new CliError('USAGE_INVALID', '--password-stdin 未读到密码（stdin 为空）', { detail: '密码缺失' })
          } else if (process.stdin.isTTY) {
            process.stderr.write('用户密码: ')
            password = await readStdinLine()
          }
        }
        if (!password) {
          throw new CliError('USAGE_INVALID', '缺少密码（非 TTY 不会提示输入）。用 -p <pwd> 或 --password-stdin', { detail: '密码缺失' })
        }
        validatePassword(password)

        const body = {
          username: opts.username,
          nickname: opts.nickname,
          password,
          mobile: opts.mobile,
          email: opts.email,
          sex: opts.sex !== undefined ? Number(opts.sex) : undefined,
          deptId: opts.dept !== undefined ? Number(opts.dept) : undefined,
          postIds: opts.posts !== undefined ? parseIds(opts.posts, '--posts') : undefined
        }
        if (opts.dryRun) {
          const { password: _pw, ...bodySafe } = body
          process.exitCode = renderer.ok({ dryRun: true, body: bodySafe }, (d) => `(dry-run) 将提交: ${JSON.stringify(d.body, null, 2)}\n`)
          return
        }
        const newId = await createUserApi(buildApiClient(g, renderer)).create(body)
        process.exitCode = renderer.ok(
          { id: newId, username: opts.username, nickname: opts.nickname },
          (d) => `已创建用户 id=${d.id} ${d.username}（${d.nickname}）。分配角色: yudao permission assign-user-role ${d.id} --roles <角色>\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  // ==================== permission ====================
  const permission = program
    .command('permission')
    .description('权限分配（assign 全量替换语义；跨租户配 --visit-tenant-id，超套餐菜单会被后端剔除）')

  permission
    .command('list-role-menus <roleId>')
    .description('角色当前菜单 id 全集')
    .action(async (roleIdStr, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'permission list-role-menus',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        if (!/^\d+$/.test(roleIdStr)) throw new CliError('USAGE_INVALID', `<roleId> 需要数字 id，收到: ${roleIdStr}`, { detail: 'roleId 非法' })
        const data = await createPermissionApi(buildApiClient(g, renderer)).listRoleMenus(Number(roleIdStr))
        process.exitCode = renderer.ok(data, (ids) => `${ids.join(',')}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  permission
    .command('assign-role-menu <roleId>')
    .description('分配角色菜单（--add-menu 树勾选语义与 tenant package update 共用；提交后回读对比 submitted/effective）')
    .option('--add-menu <ref>', '加入菜单（可重复；ref=id|/path|name，目录展开子树+补祖先链）', collect, [] as string[])
    .option('--remove-menu <ref>', '移除菜单（可重复；子树收缩+祖先链收紧）', collect, [] as string[])
    .option('--menu-ids <id,id,...>', '全量模式：给定 id 集合原样替换（与 --add/--remove 互斥）')
    .option('--dry-run', '打印将提交的 submitted 集合，不落库')
    .action(async (roleIdStr, opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'permission assign-role-menu',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        if (!/^\d+$/.test(roleIdStr)) throw new CliError('USAGE_INVALID', `<roleId> 需要数字 id，收到: ${roleIdStr}`, { detail: 'roleId 非法' })
        const roleId = Number(roleIdStr)
        const client = buildApiClient(g, renderer)
        const permApi = createPermissionApi(client)
        const menuApi = createMenuApi(client)

        const current = await permApi.listRoleMenus(roleId)
        const menuIdsFlag = opts.menuIds !== undefined ? parseIds(opts.menuIds, '--menu-ids') : undefined
        if (menuIdsFlag !== undefined && (opts.addMenu.length > 0 || opts.removeMenu.length > 0)) {
          throw new CliError('USAGE_INVALID', '--menu-ids 与 --add-menu/--remove-menu 互斥', { detail: 'menu flags 互斥' })
        }

        let submitted: number[]
        if (menuIdsFlag !== undefined) {
          submitted = menuIdsFlag
        } else {
          const all = await menuApi.simpleList()
          const addIds = (opts.addMenu as string[]).map((r) => resolveMenuRef(r, all))
          const removeIds = (opts.removeMenu as string[]).map((r) => resolveMenuRef(r, all))
          submitted = applyMenuSetOps(current, addIds, removeIds, all).menuIds
        }

        if (opts.dryRun) {
          process.exitCode = renderer.ok(
            { dryRun: true, submitted: { roleId, menuIds: submitted } },
            (d) => `(dry-run) 将提交: ${JSON.stringify(d.submitted)}\n`
          )
          return
        }

        await permApi.assignRoleMenu(roleId, submitted)
        // 回读对比：后端 handleTenantMenu 会静默剔除超套餐菜单——CLI 显式化（D5 degraded 如实告知）
        const effective = await permApi.listRoleMenus(roleId)
        const filteredOut = submitted.filter((id) => !effective.includes(id))
        if (filteredOut.length > 0) {
          const all = await menuApi.simpleList()
          const detail = describeMenuIds(filteredOut, all)
            .map((e) => `${e.name}(id=${e.id})`)
            .join(', ')
          renderer.warn(
            'MENU_FILTERED_BY_PACKAGE',
            `请求 ${submitted.length} 个菜单，实际生效 ${effective.length} 个；超出套餐范围的菜单被后端剔除: ${detail}（跨租户分配受目标租户套餐限制）`
          )
        }
        process.exitCode = renderer.ok(
          { submitted: { roleId, menuIds: submitted }, effective: { roleId, menuIds: effective } },
          (d) =>
            `已分配角色 ${roleId} 菜单：请求 ${d.submitted.menuIds.length} 个，生效 ${d.effective.menuIds.length} 个` +
            (d.submitted.menuIds.length !== d.effective.menuIds.length ? '（超套餐菜单被剔除，见 warnings）' : '') +
            '\n'
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  permission
    .command('list-user-roles <userId>')
    .description('用户当前角色 id 全集')
    .action(async (userIdStr, _opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'permission list-user-roles',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        if (!/^\d+$/.test(userIdStr)) throw new CliError('USAGE_INVALID', `<userId> 需要数字 id，收到: ${userIdStr}`, { detail: 'userId 非法' })
        const data = await createPermissionApi(buildApiClient(g, renderer)).listUserRoles(Number(userIdStr))
        process.exitCode = renderer.ok(data, (ids) => `${ids.join(',')}\n`)
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })

  permission
    .command('assign-user-role <userId>')
    .description('分配用户角色（--roles 接受 id|name 混合，全量替换，幂等）')
    .requiredOption('--roles <ref,ref,...>', '角色列表（逗号分隔，每项 id|name；name 经 role simple-list 解析）')
    .option('--dry-run', '打印将提交的 submitted 集合，不落库')
    .action(async (userIdStr, opts, cmd) => {
      const g = getGlobalOpts(cmd)
      const renderer = new Renderer({
        command: 'permission assign-user-role',
        meta: { version, profile: g.profile ?? 'local' },
        jsonMode: shouldJson(g),
        verbose: !!g.verbose,
        quiet: !!g.quiet
      })
      try {
        if (!/^\d+$/.test(userIdStr)) throw new CliError('USAGE_INVALID', `<userId> 需要数字 id，收到: ${userIdStr}`, { detail: 'userId 非法' })
        const userId = Number(userIdStr)
        const client = buildApiClient(g, renderer)
        const roleApi = createRoleApi(client)

        const refs = String(opts.roles)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        const roleIds: number[] = []
        for (const ref of refs) {
          if (/^\d+$/.test(ref)) roleIds.push(Number(ref))
          else roleIds.push((await resolveRoleRef(ref, roleApi)).id)
        }

        if (opts.dryRun) {
          process.exitCode = renderer.ok(
            { dryRun: true, submitted: { userId, roleIds } },
            (d) => `(dry-run) 将提交: ${JSON.stringify(d.submitted)}\n`
          )
          return
        }

        const permApi = createPermissionApi(client)
        await permApi.assignUserRole(userId, roleIds)
        const effective = await permApi.listUserRoles(userId)
        process.exitCode = renderer.ok(
          { submitted: { userId, roleIds }, effective: { userId, roleIds: effective } },
          (d) => `已分配用户 ${d.submitted.userId} 角色: ${d.submitted.roleIds.join(', ')}（全量替换，幂等）\n`
        )
      } catch (err) {
        process.exitCode = renderer.fail(err)
      }
    })
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}
