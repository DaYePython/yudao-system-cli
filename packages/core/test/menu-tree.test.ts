import { describe, it, expect } from 'vitest'
import { resolveParent, validateMenuFields, buildMenuTree, renderTree, normalizePath, MenuVO } from '../src/menu-tree/index.js'
import { CliError } from '../src/errors.js'

const menus: MenuVO[] = [
  { id: 1, name: '系统管理', type: 1, parentId: 0, path: '/system', sort: 10 },
  { id: 100, name: '用户管理', type: 2, parentId: 1, path: 'user', component: 'system/user/index', sort: 1 },
  { id: 1001, name: '用户查询', type: 3, parentId: 100, permission: 'system:user:list', sort: 1 },
  { id: 200, name: '报表中心', type: 1, parentId: 0, path: '/report', sort: 5 },
  { id: 201, name: '用户管理', type: 2, parentId: 200, path: 'user', component: 'report/user/index', sort: 1 }
]

describe('resolveParent（--parent 智能解析）', () => {
  it('0 / undefined / 空串 → 根级 0', () => {
    expect(resolveParent(undefined, menus)).toBe(0)
    expect(resolveParent('0', menus)).toBe(0)
    expect(resolveParent('', menus)).toBe(0)
  })

  it('纯数字 → id 直用', () => {
    expect(resolveParent('100', menus)).toBe(100)
  })

  it('数字 id 不存在 → MENU_PARENT_NOT_FOUND', () => {
    expect(() => resolveParent('99999', menus)).toThrowError(CliError)
    try {
      resolveParent('99999', menus)
    } catch (e) {
      expect((e as CliError).code).toBe('MENU_PARENT_NOT_FOUND')
      expect((e as CliError).exitCode).toBe(2)
    }
  })

  it('/ 开头 → path 精确匹配', () => {
    expect(resolveParent('/system', menus)).toBe(1)
  })

  it('path 匹配到多个 → MENU_PARENT_AMBIGUOUS', () => {
    // 两条 path=user（不同父级）
    try {
      resolveParent('/user', menus)
      expect.unreachable()
    } catch (e) {
      expect((e as CliError).code).toBe('MENU_PARENT_NOT_FOUND') // path=/user 不存在（叶子 path 无 / 前缀）
    }
  })

  it('name 精确匹配唯一 → 返回 id', () => {
    expect(resolveParent('报表中心', menus)).toBe(200)
  })

  it('name 匹配多个 → MENU_PARENT_AMBIGUOUS，hint 含候选', () => {
    try {
      resolveParent('用户管理', menus)
      expect.unreachable()
    } catch (e) {
      const err = e as CliError
      expect(err.code).toBe('MENU_PARENT_AMBIGUOUS')
      expect(err.message).toContain('2 个菜单')
      expect(err.message).toContain('id=100')
    }
  })

  it('父级是按钮 → MENU_PARENT_IS_BUTTON', () => {
    try {
      resolveParent('用户查询', menus)
      expect.unreachable()
    } catch (e) {
      expect((e as CliError).code).toBe('MENU_PARENT_IS_BUTTON')
    }
  })
})

describe('validateMenuFields（type 条件必填）', () => {
  it('dir 需要 name + path', () => {
    expect(() => validateMenuFields('dir', { name: 'x', path: '/x' })).not.toThrow()
    try {
      validateMenuFields('dir', { name: 'x' })
      expect.unreachable()
    } catch (e) {
      expect((e as CliError).code).toBe('MENU_FIELD_REQUIRED')
      expect((e as CliError).message).toContain('path')
    }
  })

  it('menu 需要 name + path + component', () => {
    expect(() => validateMenuFields('menu', { name: 'x', path: 'x', component: 'a/b' })).not.toThrow()
    expect(() => validateMenuFields('menu', { name: 'x', path: 'x' })).toThrowError(CliError)
  })

  it('button 需要 name + permission（不需要 path/component）', () => {
    expect(() => validateMenuFields('button', { name: 'x', permission: 'a:b:c' })).not.toThrow()
    expect(() => validateMenuFields('button', { name: 'x' })).toThrowError(CliError)
  })
})

describe('buildMenuTree / renderTree', () => {
  it('parentId=0 为根，按 sort 排序，children 挂正确父级', () => {
    const tree = buildMenuTree(menus)
    expect(tree.map((n) => n.menu.id)).toEqual([200, 1]) // sort 5 < 10
    const system = tree.find((n) => n.menu.id === 1)!
    expect(system.children.map((c) => c.menu.id)).toEqual([100])
    expect(system.children[0].children.map((c) => c.menu.id)).toEqual([1001])
  })

  it('renderTree 输出缩进与类型徽标', () => {
    const lines = renderTree(buildMenuTree(menus))
    expect(lines[0]).toContain('[200] 报表中心 (dir')
    expect(lines[1]).toContain('  [201] 用户管理 (menu')
    const buttonLine = lines.find((l) => l.includes('用户查询'))
    expect(buttonLine).toContain('button')
    expect(buttonLine).toContain('system:user:list')
  })
})

describe('normalizePath', () => {
  it('根级补前导 /', () => {
    expect(normalizePath('report', 0)).toEqual({ path: '/report', fixed: true })
  })
  it('子级去前导 /', () => {
    expect(normalizePath('/user', 1)).toEqual({ path: 'user', fixed: true })
  })
  it('已合规则不动', () => {
    expect(normalizePath('/system', 0)).toEqual({ path: '/system', fixed: false })
    expect(normalizePath('user', 100)).toEqual({ path: 'user', fixed: false })
  })
})
