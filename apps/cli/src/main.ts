#!/usr/bin/env node
import { Command } from 'commander'
import { createRequire } from 'node:module'
import { registerAuthCommand, GlobalOpts } from './commands/auth.js'
import { registerMenuCommand } from './commands/menu.js'
import { registerDictCommand } from './commands/dict.js'
import { registerConfigCommand } from './commands/config.js'
import { registerTenantCommand } from './commands/tenant.js'
import { registerRoleUserPermissionCommands } from './commands/role-user.js'

const packageJson = createRequire(import.meta.url)('../package.json') as { version: string }
const version = packageJson.version

const program = new Command()

program
  .name('yudao')
  .description('管理芋道(yudao)后台系统的菜单/字典/参数/租户体系（人类终端 + AI Agent --json 双受众）')
  .version(version, '--version')
  .option('--json', '结构化输出（envelope）；非 TTY 自动开启')
  .option('--profile <name>', '环境名（local/test），决定读哪个 .env.<name> 与凭据文件', 'local')
  .option('--base-url <url>', '覆盖后端地址（不含 /admin-api）')
  .option('--api-url <path>', '覆盖 API 前缀（默认 /admin-api）')
  .option('--tenant-id <id>', '覆盖租户 id')
  .option(
    '--visit-tenant-id <id>',
    '跨租户访问头：请求以"访问租户"身份落到目标租户（需登录用户持 system:tenant:visit 权限）；0 = 显式不发送'
  )
  .option('--timeout <ms>', 'HTTP 超时毫秒数', undefined as unknown as string)
  .option('--verbose', 'stderr 输出详细日志（含请求进度）')
  .option('--quiet', 'stderr 仅输出错误')
  .option('--no-color', '禁用彩色输出（同时尊重 NO_COLOR 环境变量）')
  .showHelpAfterError(false)
  .exitOverride((err) => {
    // commander 用法错误统一映射 exit 2（DESIGN.md §6.3）
    if (err.code === 'commander.version' || err.code === 'commander.help' || err.code === 'commander.helpDisplayed') process.exit(0)
    if (
      err.code === 'commander.invalidArgument' ||
      err.code === 'commander.missingArgument' ||
      err.code === 'commander.unknownCommand' ||
      err.code === 'commander.unknownOption'
    ) {
      process.stderr.write(`${err.message}\n运行 yudao --help 查看用法\n`)
      process.exit(2)
    }
    process.exit(2)
  })

registerAuthCommand(program, version)
registerMenuCommand(program, version)
registerDictCommand(program, version)
registerConfigCommand(program, version)
registerTenantCommand(program, version)
registerRoleUserPermissionCommands(program, version)

program.parseAsync(process.argv).catch((err) => {
  process.stderr.write(`错误: ${(err as Error)?.message ?? String(err)}\n`)
  process.exit(1)
})

export type { GlobalOpts }
