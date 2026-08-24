import { CliError } from '../errors.js'

/**
 * --expire-time 三形态解析（v1.2 设计稿 §4.3）：
 * - ISO 日期 `2027-12-31` → 补当天尾 T23:59:59（本地时区）；
 * - ISO 日期时间 `2027-12-31T10:00:00` → 原样（本地时区解释）；
 * - 相对偏移 `+30d` / `+6m` / `+1y`（d=天 m=月 y=年，从当前时刻起算）；
 * - 纯数字 → 毫秒时间戳原样。
 * 返回毫秒时间戳；解析失败抛 TENANT_EXPIRE_TIME_INVALID（exit 2）。
 */
export function parseExpireTime(value: string, now: Date = new Date()): number {
  const v = value.trim()

  // 纯数字 → 毫秒时间戳
  if (/^\d+$/.test(v)) {
    const n = Number(v)
    if (n <= 0) throw invalid(v)
    return n
  }

  // 相对偏移：+30d / +6m / +1y（可组合 +1y6m）
  if (/^\+[0-9]+[dmy]+$/.test(v)) {
    const d = new Date(now)
    const match = v.matchAll(/([0-9]+)([dmy])/g)
    let applied = false
    for (const m of match) {
      const n = Number(m[1])
      if (m[2] === 'd') d.setDate(d.getDate() + n)
      else if (m[2] === 'm') d.setMonth(d.getMonth() + n)
      else d.setFullYear(d.getFullYear() + n)
      applied = true
    }
    if (!applied) throw invalid(v)
    return d.getTime()
  }

  // ISO 日期：2027-12-31 → 当天尾 23:59:59.999
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T23:59:59`)
    if (Number.isNaN(d.getTime())) throw invalid(v)
    return d.getTime()
  }

  // ISO 日期时间：2027-12-31T10:00:00（秒可省）
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v)) {
    const withSec = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00` : v
    const d = new Date(withSec)
    if (Number.isNaN(d.getTime())) throw invalid(v)
    return d.getTime()
  }

  throw invalid(v)
}

function invalid(value: string): CliError {
  return new CliError('TENANT_EXPIRE_TIME_INVALID', `--expire-time 无法解析: ${value}`, { value })
}

/** username 规则（后端同款）：^[a-zA-Z0-9]{4,30}$ */
export function validateUsername(username: string): void {
  if (!/^[a-zA-Z0-9]{4,30}$/.test(username)) {
    throw new CliError('USER_USERNAME_INVALID', `用户名须为 4-30 位字母数字: ${username}`, { username })
  }
}

/** 密码规则（后端同款）：4-16 位 */
export function validatePassword(password: string): void {
  if (password.length < 4 || password.length > 16) {
    throw new CliError('USER_PASSWORD_INVALID', `密码长度须为 4-16 位（收到 ${password.length} 位）`, {})
  }
}
