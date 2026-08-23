/** 逐行解析 NDJSON；返回解析结果或带行号的错误（DESIGN.md §5.4 / §6.4 TRANSFORM_INVALID_INPUT） */
export function parseNdjson(text: string): { ok: true; records: unknown[] } | { ok: false; line: number; snippet: string } {
  const records: unknown[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (raw === '') continue
    try {
      records.push(JSON.parse(raw))
    } catch {
      return { ok: false, line: i + 1, snippet: raw.slice(0, 80) }
    }
  }
  return { ok: true, records }
}
