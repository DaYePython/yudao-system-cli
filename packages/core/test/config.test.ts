import { describe, it, expect, afterAll } from 'vitest'
import { readEnvFile, resolveConfig, findEnvFile } from '../src/config/resolve.js'
import { CliError } from '../src/errors.js'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('readEnvFile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yudao-env-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  it('解析 VITE_ 变量：引号剥离、注释行跳过、行内注释', () => {
    const file = join(dir, '.env.local')
    writeFileSync(
      file,
      ['# 注释行', "VITE_BASE_URL='http://localhost:48080'", 'VITE_API_URL=/admin-api', 'VITE_TENANT_ID=1  # 行内注释'].join('\n')
    )
    const vars = readEnvFile(file)
    expect(vars.VITE_BASE_URL).toBe('http://localhost:48080')
    expect(vars.VITE_API_URL).toBe('/admin-api')
    expect(vars.VITE_TENANT_ID).toBe('1')
  })
  it('文件不存在返回空对象', () => {
    expect(readEnvFile(join(dir, '.env.nonexistent'))).toEqual({})
  })
})

describe('findEnvFile（向上查找，全局 bin 在任意子目录可用）', () => {
  const root = mkdtempSync(join(tmpdir(), 'yudao-find-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const rootEnv = join(root, '.env.local')
  writeFileSync(rootEnv, 'VITE_BASE_URL=http://root\nVITE_TENANT_ID=1\n')

  it('cwd 命中优先于父级', () => {
    const sub = join(root, 'with-own-env')
    mkdirSync(sub)
    writeFileSync(join(sub, '.env.local'), 'VITE_BASE_URL=http://sub\n')
    expect(findEnvFile('local', sub)).toBe(join(sub, '.env.local'))
    rmSync(join(sub, '.env.local'))
  })

  it('cwd 无则向上逐级查找直到根级 env 文件', () => {
    const deep = join(root, 'x', 'y', 'z')
    mkdirSync(deep, { recursive: true })
    expect(findEnvFile('local', deep)).toBe(rootEnv)
  })

  it('resolveConfig 从深层子目录读到根级 env 文件', () => {
    const deep = join(root, 'x', 'y')
    mkdirSync(deep, { recursive: true })
    const cfg = resolveConfig({ cwd: deep, env: {} })
    expect(cfg.baseUrl).toBe('http://root')
    expect(cfg.tenantId).toBe(1)
    expect(cfg.sources.baseUrl).toBe('file')
  })
})

describe('resolveConfig 优先级链：flag > env > file > default', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yudao-cfg-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const writeEnv = (content: string) => writeFileSync(join(dir, '.env.local'), content)

  it('file 层：VITE_BASE_URL 兼容读取并拼接', () => {
    writeEnv("VITE_BASE_URL='http://localhost:48080'\nVITE_API_URL=/admin-api\nVITE_TENANT_ID=1\n")
    const cfg = resolveConfig({ cwd: dir, env: {} })
    expect(cfg.baseUrl).toBe('http://localhost:48080')
    expect(cfg.apiUrl).toBe('/admin-api')
    expect(cfg.tenantId).toBe(1)
    expect(cfg.sources.baseUrl).toBe('file')
  })

  it('env 层覆盖 file 层（只认 YUDAO_*）', () => {
    writeEnv("VITE_BASE_URL='http://from-file'\nVITE_TENANT_ID=1\n")
    const cfg = resolveConfig({ cwd: dir, env: { YUDAO_BASE_URL: 'http://from-env' } })
    expect(cfg.baseUrl).toBe('http://from-env')
    expect(cfg.sources.baseUrl).toBe('env')
  })

  it('flag 层覆盖一切', () => {
    writeEnv("VITE_BASE_URL='http://from-file'\nVITE_TENANT_ID=1\n")
    const cfg = resolveConfig({ cwd: dir, env: { YUDAO_BASE_URL: 'http://from-env' }, baseUrl: 'http://from-flag' })
    expect(cfg.baseUrl).toBe('http://from-flag')
    expect(cfg.sources.baseUrl).toBe('flag')
  })

  it('env 层不认 VITE_ 前缀（避免与前端构建工具冲突）', () => {
    writeEnv("VITE_BASE_URL='http://from-file'\nVITE_TENANT_ID=1\n")
    const cfg = resolveConfig({ cwd: dir, env: { VITE_BASE_URL: 'http://should-ignore' } })
    // env 里的 VITE_BASE_URL 被忽略，落回 file 层的值
    expect(cfg.baseUrl).toBe('http://from-file')
    expect(cfg.sources.baseUrl).toBe('file')
  })

  it('缺 baseUrl → CONFIG_MISSING exit 3', () => {
    writeEnv('')
    try {
      resolveConfig({ cwd: dir, env: {} })
      expect.unreachable()
    } catch (e) {
      const err = e as CliError
      expect(err.code).toBe('CONFIG_MISSING')
      expect(err.exitCode).toBe(3)
    }
  })

  it('baseUrl 尾部斜杠被剥除，apiUrl 补前导斜杠', () => {
    writeEnv('')
    const cfg = resolveConfig({ cwd: dir, env: {}, baseUrl: 'http://x:1///', apiUrl: 'admin-api', tenantId: 2 })
    expect(cfg.baseUrl).toBe('http://x:1')
    expect(cfg.apiUrl).toBe('/admin-api')
  })
})
