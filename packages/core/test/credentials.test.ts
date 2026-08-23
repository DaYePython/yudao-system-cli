import { describe, it, expect } from 'vitest'
import {
  maskToken,
  saveCredentials,
  loadCredentials,
  clearCredentials,
  credentialsPath,
  credentialsPermissionsTooWide,
  Credentials
} from '../src/session/credentials.js'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sample: Credentials = {
  profile: 'local',
  baseUrl: 'http://localhost:48080',
  tenantId: 1,
  accessToken: 'a'.repeat(30),
  refreshToken: 'b'.repeat(30),
  expiresTime: Date.now() + 3_600_000,
  userId: 1,
  username: 'admin',
  savedAt: Date.now()
}

describe('maskToken（凭据不泄漏）', () => {
  it('前 6 后 4，中间省略', () => {
    expect(maskToken('abcdef0123456789wxyz')).toBe('abcdef…wxyz')
  })
  it('短 token 进一步脱敏', () => {
    expect(maskToken('shortytoken')).toBe('shorty…oken') // 11 位 > 10，走前6后4
    expect(maskToken('abc')).toBe('ab…')
    expect(maskToken('')).toBe('')
  })
})

describe('credentials 文件（0600 原子写）', () => {
  const envDir = mkdtempSync(join(tmpdir(), 'yudao-cred-'))
  const env = { XDG_CONFIG_HOME: envDir }

  it('save → load 往返一致且权限 0600', () => {
    const path = saveCredentials(sample, env)
    expect(path).toBe(credentialsPath('local', env))
    const loaded = loadCredentials('local', env)
    expect(loaded).toEqual(sample)
    const mode = statSync(path).mode & 0o777
    expect(mode).toBe(0o600)
    expect(credentialsPermissionsTooWide(path)).toBe(false)
  })

  it('clear 后 load 返回 null', () => {
    clearCredentials('local', env)
    expect(loadCredentials('local', env)).toBeNull()
  })

  rmSync(envDir, { recursive: true, force: true })
})
