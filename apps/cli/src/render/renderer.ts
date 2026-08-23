import { Envelope, Warning, failureEnvelope, successEnvelope } from '@yudao-cli/shared'
import { CliError } from '@yudao-cli/core'

export interface RenderContext {
  command: string
  meta: { version: string; profile: string; baseUrl?: string }
  jsonMode: boolean
  verbose: boolean
  /** --quiet：stderr 仅输出错误（DESIGN.md §4.1） */
  quiet?: boolean
  onWarning?: (w: Warning) => void
}

export class Renderer {
  private readonly warnings: Warning[] = []
  private readonly started = Date.now()

  constructor(private readonly ctx: RenderContext) {}

  warn(code: string, message: string): void {
    const w = { code, message }
    this.warnings.push(w)
    // envelope 的 warnings[] 始终完整；stderr 展示受 quiet/verbose 控制
    if (!this.ctx.quiet && (!this.ctx.jsonMode || this.ctx.verbose)) process.stderr.write(`警告: ${message}\n`)
    this.ctx.onWarning?.(w)
  }

  log(message: string): void {
    if (this.ctx.quiet) return
    // 人类模式进度走 stderr（DESIGN.md §5.1 通道纪律）；--json 模式仅 verbose 时输出
    if (!this.ctx.jsonMode || this.ctx.verbose) process.stderr.write(`${message}\n`)
  }

  /** 命令成功：渲染数据并返回退出码 0 */
  ok<T>(data: T, renderHuman?: (data: T) => string): number {
    if (this.ctx.jsonMode) {
      const envelope: Envelope<T> = successEnvelope(
        this.ctx.command,
        data,
        {
          ...this.ctx.meta,
          elapsedMs: Date.now() - this.started
        },
        this.warnings
      )
      process.stdout.write(JSON.stringify(envelope, null, 2) + '\n')
    } else if (renderHuman) {
      process.stdout.write(renderHuman(data))
    }
    return 0
  }

  /** 命令失败：stdout 输出失败 envelope（Agent 唯一解析入口），stderr 一行人类摘要 */
  fail(err: unknown): number {
    const cliErr = toCliError(err)
    if (this.ctx.jsonMode) {
      const envelope = failureEnvelope(
        this.ctx.command,
        {
          code: cliErr.code,
          severity: cliErr.severity,
          message: cliErr.message,
          hint: cliErr.hint,
          retryable: cliErr.retryable
        },
        { ...this.ctx.meta, elapsedMs: Date.now() - this.started },
        this.warnings
      )
      process.stdout.write(JSON.stringify(envelope, null, 2) + '\n')
    }
    process.stderr.write(`错误[${cliErr.code}]: ${cliErr.message}\n提示: ${cliErr.hint}\n`)
    if (this.ctx.verbose && !(err instanceof CliError)) {
      process.stderr.write(`${(err as Error)?.stack ?? String(err)}\n`)
    }
    return cliErr.exitCode
  }

  /** NDJSON 批量：单行 envelope 到 stdout，返回值供调用方累计 */
  ndjsonLine(envelope: Envelope): void {
    process.stdout.write(JSON.stringify(envelope) + '\n')
  }
}

export function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err
  const message = err instanceof Error ? err.message : String(err)
  return new CliError('INTERNAL', `未预期的内部错误: ${message}`)
}
