import { it, expect } from 'vitest'
import { parseExpireTime, validateUsername, validatePassword, CliError } from '../src/index.js'

/** --expire-time 三形态解析 + 用户名/密码预校验（v1.2 设计稿 §4.3/§4.6） */

const NOW = new Date('2026-08-24T12:00:00')

it('纯数字 → 毫秒时间戳原样', () => {
  expect(parseExpireTime('1893456000000', NOW)).toBe(1893456000000)
})

it('纯数字 0/负数 → TENANT_EXPIRE_TIME_INVALID', () => {
  expect(() => parseExpireTime('0', NOW)).toThrowError(CliError)
  expect(() => parseExpireTime('-1', NOW)).toThrowError(/无法解析/)
})

it('ISO 日期 → 补当天尾 23:59:59（本地时区）', () => {
  expect(parseExpireTime('2027-12-31', NOW)).toBe(new Date('2027-12-31T23:59:59').getTime())
})

it('ISO 日期时间（含秒/不含秒）→ 本地时区解释', () => {
  expect(parseExpireTime('2027-12-31T10:00:00', NOW)).toBe(new Date('2027-12-31T10:00:00').getTime())
  expect(parseExpireTime('2027-12-31T10:00', NOW)).toBe(new Date('2027-12-31T10:00:00').getTime())
})

it('相对偏移 +30d/+6m/+1y → 从当前时刻起算', () => {
  const d30 = new Date(NOW)
  d30.setDate(d30.getDate() + 30)
  expect(parseExpireTime('+30d', NOW)).toBe(d30.getTime())

  const m6 = new Date(NOW)
  m6.setMonth(m6.getMonth() + 6)
  expect(parseExpireTime('+6m', NOW)).toBe(m6.getTime())

  const y1 = new Date(NOW)
  y1.setFullYear(y1.getFullYear() + 1)
  expect(parseExpireTime('+1y', NOW)).toBe(y1.getTime())
})

it('非法格式 → TENANT_EXPIRE_TIME_INVALID（exit 2）', () => {
  for (const bad of ['2027-13-99', 'abc', '+30x', '+d', '2027/12/31', '2027-12', '']) {
    expect(() => parseExpireTime(bad, NOW), `输入 "${bad}" 应报错`).toThrowError(CliError)
  }
})

it('validateUsername：4-30 位字母数字通过，其余 USER_USERNAME_INVALID', () => {
  validateUsername('abcd')
  validateUsername('a'.repeat(30))
  validateUsername('user123')
  for (const bad of ['abc', 'a'.repeat(31), '有中文', 'user-name', 'user@name']) {
    expect(() => validateUsername(bad), `用户名 "${bad}" 应报错`).toThrowError(CliError)
  }
})

it('validatePassword：4-16 位通过，越界 USER_PASSWORD_INVALID', () => {
  validatePassword('1234')
  validatePassword('a'.repeat(16))
  for (const bad of ['123', 'a'.repeat(17)]) {
    expect(() => validatePassword(bad), `密码长度 ${bad.length} 应报错`).toThrowError(CliError)
  }
})
