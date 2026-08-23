import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** monorepo 根目录（test/ 在 apps/cli/test 下，向上三级） */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

/** 已构建的 bin 入口（pretest 保证存在） */
export const CLI = path.join(ROOT, 'apps', 'cli', 'dist', 'main.js')

export interface CliResult {
  code: number
  stdout: string
  stderr: string
  /** stdout 可解析为 JSON 时为解析结果，否则 null */
  json: any | null
}

export interface RunOptions {
  env?: Record<string, string>
  cwd?: string
  stdin?: string
  timeoutMs?: number
}

/** 以真实子进程跑 CLI（非 TTY → 自动 --json 生效） */
export function runCli(args: string[], opts: RunOptions = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: opts.cwd ?? ROOT,
      env: { ...process.env, ...opts.env },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`超时（${opts.timeoutMs ?? 30000}ms）: yudao ${args.join(' ')}`))
    }, opts.timeoutMs ?? 30000)
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      let json: any = null
      try {
        json = JSON.parse(stdout)
      } catch {
        json = null
      }
      resolve({ code: code ?? -1, stdout, stderr, json })
    })
    if (opts.stdin !== undefined) child.stdin.write(opts.stdin)
    child.stdin.end()
  })
}

/** 隔离的凭据目录（XDG_CONFIG_HOME 语义，不污染真实 ~/.config） */
export function tempConfigHome(): { dir: string; env: () => Record<string, string>; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'yudao-e2e-'))
  return {
    dir,
    env: () => ({ XDG_CONFIG_HOME: dir }),
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  }
}
