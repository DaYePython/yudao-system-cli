/** `--json` 模式的统一输出包裹结构（DESIGN.md §5.2） */
export interface Envelope<T = unknown> {
  ok: boolean
  command: string
  data: T | null
  warnings: Warning[]
  error: StructuredError | null
  meta: Meta
  /** 仅 NDJSON 批量模式：回显该行输入 */
  input?: unknown
}

export interface Warning {
  code: string
  message: string
}

export interface StructuredError {
  code: string
  severity: 'fatal' | 'degraded' | 'notice'
  message: string
  hint: string
  retryable: boolean
}

export interface Meta {
  version: string
  profile: string
  baseUrl?: string
  elapsedMs: number
}

export function successEnvelope<T>(
  command: string,
  data: T,
  meta: Omit<Meta, 'elapsedMs'> & { elapsedMs?: number },
  warnings: Warning[] = []
): Envelope<T> {
  return { ok: true, command, data, warnings, error: null, meta: { elapsedMs: 0, ...meta } }
}

export function failureEnvelope(
  command: string,
  error: StructuredError,
  meta: Omit<Meta, 'elapsedMs'> & { elapsedMs?: number },
  warnings: Warning[] = []
): Envelope<null> {
  return { ok: false, command, data: null, warnings, error, meta: { elapsedMs: 0, ...meta } }
}
