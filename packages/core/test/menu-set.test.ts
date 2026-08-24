import { it, expect } from 'vitest'
import { resolveMenuRef, applyMenuSetOps, describeMenuIds } from '../src/index.js'
import type { MenuVO } from '../src/index.js'
import { CliError } from '../src/index.js'

/**
 * menu-set 集合运算（v1.2 设计稿 §5.3）分支覆盖：
 * add 展开/补祖先、remove 收紧、混合、diff、ref 解析三形态与错误分支。
 *
 * 测试树：
 * 1 报表中心(dir)
 * ├── 10 销售报表(menu)
 * │   ├── 101 导出(button)
 * │   └── 102 明细(button)
 * └── 11 库存报表(menu)
 *     └── 111 导出(button)
 * 2 系统管理(dir，独立根)
 */

const menu = (id: number, name: string, parentId: number, type: number, path?: string): MenuVO => ({
  id,
  name,
  parentId,
  type,
  path,
  permission: type === 3 ? `p:${id}` : undefined
})

const ALL: MenuVO[] = [
  menu(1, '报表中心', 0, 1, '/report'),
  menu(10, '销售报表', 1, 2, 'sales'),
  menu(101, '销售导出', 10, 3),
  menu(102, '销售明细', 10, 3),
  menu(11, '库存报表', 1, 2, 'stock'),
  menu(111, '库存导出', 11, 3),
  menu(2, '系统管理', 0, 1, '/system')
]

// ---------- resolveMenuRef ----------

it('ref=纯数字 → 按 id 命中（按钮也可命中）', () => {
  expect(resolveMenuRef('101', ALL)).toBe(101)
})

it('ref=/开头 → 按 path 精确命中', () => {
  expect(resolveMenuRef('/report', ALL)).toBe(1)
})

it('ref=名称 → 按 name 精确命中', () => {
  expect(resolveMenuRef('销售报表', ALL)).toBe(10)
})

it('ref 未命中（id/path/name 三形态）→ MENU_REF_NOT_FOUND', () => {
  expect(() => resolveMenuRef('999', ALL)).toThrowError(CliError)
  expect(() => resolveMenuRef('999', ALL)).toThrowError(/id=999/)
  expect(() => resolveMenuRef('/nope', ALL)).toThrowError(/path=\/nope/)
  expect(() => resolveMenuRef('不存在', ALL)).toThrowError(/name=不存在/)
})

it('ref 多命中 → MENU_REF_AMBIGUOUS', () => {
  const dup = [...ALL, menu(201, '销售报表', 2, 2, 'dup')]
  expect(() => resolveMenuRef('销售报表', dup)).toThrowError(CliError)
  expect(() => resolveMenuRef('销售报表', dup)).toThrowError(/匹配到 2 个菜单/)
})

// ---------- applyMenuSetOps：add ----------

it('add 叶子节点 → 补全祖先链（半选父节点随行）', () => {
  const r = applyMenuSetOps([], [101], [], ALL)
  expect(r.menuIds).toEqual([1, 10, 101])
  expect(r.added).toEqual([1, 10, 101])
  expect(r.removed).toEqual([])
  expect(r.prunedAncestors).toEqual([])
})

it('add 目录 → 展开整棵子树 + 自身', () => {
  const r = applyMenuSetOps([], [1], [], ALL)
  expect(r.menuIds).toEqual([1, 10, 11, 101, 102, 111])
})

it('add 到非空集合 → 并集，不破坏既有内容', () => {
  const r = applyMenuSetOps([2], [101], [], ALL)
  expect(r.menuIds).toEqual([1, 2, 10, 101])
})

// ---------- applyMenuSetOps：remove ----------

it('remove 整棵子树 → 祖先无剩余选中时连带收紧（prunedAncestors 逐个上报）', () => {
  const r = applyMenuSetOps([1, 10, 101, 102], [], [101], ALL)
  // remove 101：cand 剩 [1,10,102]；祖先链 10(还有102)、1(还有10/102) → 均保留
  expect(r.menuIds).toEqual([1, 10, 102])
  expect(r.prunedAncestors).toEqual([])
})

it('remove 后祖先子树清空 → 祖先连带移除并上报', () => {
  // remove 102：cand 剩 [1,10,101]；祖先 10 有 101 保留；1 有 10/101 保留
  const r1 = applyMenuSetOps([1, 10, 101, 102], [], [102], ALL)
  expect(r1.menuIds).toEqual([1, 10, 101])
  // remove 101 与 102（两次点名）→ 10 无剩余 → 10 收紧；1 亦无剩余 → 1 收紧
  const r2 = applyMenuSetOps([1, 10, 101, 102], [], [101, 102], ALL)
  expect(r2.menuIds).toEqual([])
  expect(r2.removed).toEqual([1, 10, 101, 102])
  // 点名的是 101/102；1 与 10 是被连带移除的未点名祖先
  expect(r2.prunedAncestors.sort((a, b) => a - b)).toEqual([1, 10])
})

it('remove 点名祖先本身 → 不进 prunedAncestors（removed 覆盖）', () => {
  const r = applyMenuSetOps([1, 10, 101], [], [1], ALL)
  expect(r.menuIds).toEqual([])
  expect(r.removed).toEqual([1, 10, 101])
  expect(r.prunedAncestors).toEqual([])
})

it('remove 不相关子树 → 集合不变（祖先仍有其他分支保留）', () => {
  const r = applyMenuSetOps([1, 10, 101, 11, 111], [], [11], ALL)
  // remove 11 子树：祖先 1 仍有 10/101 → 保留
  expect(r.menuIds).toEqual([1, 10, 101])
  expect(r.prunedAncestors).toEqual([])
  expect(r.removed).toEqual([11, 111])
})

// ---------- 混合 ----------

it('混合：先全部 add 再全部 remove', () => {
  // add 102（补 1,10）+ remove 101 → 结果 [1,10,102]
  const r = applyMenuSetOps([101], [102], [101], ALL)
  expect(r.menuIds).toEqual([1, 10, 102])
})

it('add 后 remove 同一子树 → 净效果为零', () => {
  const r = applyMenuSetOps([2], [101], [101], ALL)
  expect(r.menuIds).toEqual([2])
  expect(r.added).toEqual([])
  expect(r.removed).toEqual([])
})

// ---------- describeMenuIds ----------

it('describeMenuIds 附 name/type 详情；未知 id 标注（未知菜单）', () => {
  const d = describeMenuIds([1, 999], ALL)
  expect(d[0]).toEqual({ id: 1, name: '报表中心', type: 1 })
  expect(d[1]).toEqual({ id: 999, name: '(未知菜单)', type: 0 })
})

it('空 add 空 remove → 原样返回', () => {
  const r = applyMenuSetOps([1, 10], [], [], ALL)
  expect(r.menuIds).toEqual([1, 10])
  expect(r.added).toEqual([])
  expect(r.removed).toEqual([])
  expect(r.prunedAncestors).toEqual([])
})
