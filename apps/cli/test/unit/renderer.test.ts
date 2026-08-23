import { describe, it, expect, vi, afterEach } from 'vitest'
import { Renderer } from '../../src/render/renderer.js'
import { CliError } from '@yudao-cli/core'

/** Renderer 通道纪律矩阵（DESIGN.md §5.1 / §4.1 --quiet） */
const ctx = (over: Partial<ConstructorParameters<typeof Renderer>[0]> = {}) => ({
  command: 'test',
  meta: { version: '1.0.0', profile: 'local' },
  jsonMode: false,
  verbose: false,
  ...over
})

afterEach(() => vi.restoreAllMocks())

describe('Renderer.log（进度 → stderr）', () => {
  it('人类模式输出', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    new Renderer(ctx()).log('进度')
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('进度'))
  })
  it('json 模式静默（除非 --verbose）', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    new Renderer(ctx({ jsonMode: true })).log('进度')
    expect(spy).not.toHaveBeenCalled()
    new Renderer(ctx({ jsonMode: true, verbose: true })).log('进度')
    expect(spy).toHaveBeenCalled()
  })
  it('--quiet 完全静默（压过 --verbose）', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    new Renderer(ctx({ verbose: true, quiet: true })).log('进度')
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('Renderer.warn（envelope warnings 始终完整，stderr 受控）', () => {
  it('--quiet 时 stderr 静默但 warnings 数组仍记录', () => {
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const r = new Renderer(ctx({ jsonMode: true, quiet: true }))
    r.warn('MENU_PATH_NORMALIZED', '已纠正')
    r.ok({ data: 1 })
    const envelope = JSON.parse(outSpy.mock.calls[0][0] as string)
    expect(envelope.warnings).toEqual([{ code: 'MENU_PATH_NORMALIZED', message: '已纠正' }])
    expect(errSpy).not.toHaveBeenCalled()
  })
})

describe('Renderer.fail（错误永远输出，--quiet 不压错误）', () => {
  it('stderr 保留错误与提示', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const r = new Renderer(ctx({ quiet: true }))
    const code = r.fail(new CliError('AUTH_NO_CREDENTIAL', '未登录'))
    expect(code).toBe(4)
    const all = spy.mock.calls.map((c) => c[0]).join('')
    expect(all).toContain('错误[AUTH_NO_CREDENTIAL]')
    expect(all).toContain('提示')
  })
})
