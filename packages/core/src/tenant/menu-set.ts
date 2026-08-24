import { MenuVO } from '../api/menu.js'
import { CliError } from '../errors.js'

/**
 * menuIds 集合运算（v1.2 设计稿 §5.3）——纯函数，无 IO。
 *
 * 心智模型：后端 menuIds = 勾选节点 + 半选父节点（前端 checkedKeys + halfCheckedKeys）。
 * - add(ref)：勾选节点并展开整棵子树，同时补全祖先链（模拟半选父节点随行）；
 * - remove(ref)：取消整个子树，并沿祖先链自底向上"收紧"——祖先的子树里已无任何选中
 *   节点时祖先一并移除（对齐树控件取消勾选后父节点从半选变全不选）。
 * - 混合：先做全部 add，再对结果做全部 remove。
 */

export interface MenuSetOpResult {
  /** 运算后的完整 menuIds 集合（升序） */
  menuIds: number[]
  /** 相对运算前的增删（remove 收紧被连带移除的祖先在 prunedAncestors 单列） */
  added: number[]
  removed: number[]
  /** remove 收紧时被连带移除、用户未点名的祖先 id（逐个 warning 用，v1.2 设计稿 §5.3） */
  prunedAncestors: number[]
}

/** 菜单引用解析（--add-menu/--remove-menu 的 <ref>）：纯数字→id；/开头→path 精确；其余→name 精确。按钮可命中。 */
export function resolveMenuRef(ref: string, allMenus: MenuVO[]): number {
  let candidates: MenuVO[]
  if (/^\d+$/.test(ref)) {
    candidates = allMenus.filter((m) => m.id === Number(ref))
    if (candidates.length === 0) throw new CliError('MENU_REF_NOT_FOUND', `菜单引用不存在: id=${ref}`, { ref })
  } else if (ref.startsWith('/')) {
    candidates = allMenus.filter((m) => m.path === ref)
    if (candidates.length === 0) throw new CliError('MENU_REF_NOT_FOUND', `菜单引用不存在: path=${ref}`, { ref })
  } else {
    candidates = allMenus.filter((m) => m.name === ref)
    if (candidates.length === 0) throw new CliError('MENU_REF_NOT_FOUND', `菜单引用不存在: name=${ref}`, { ref })
  }
  if (candidates.length > 1) {
    const sample = candidates
      .slice(0, 5)
      .map((m) => `id=${m.id}(${m.name})`)
      .join(', ')
    throw new CliError('MENU_REF_AMBIGUOUS', `"${ref}" 匹配到 ${candidates.length} 个菜单: ${sample}`, {
      ref,
      n: candidates.length,
      candidates: sample
    })
  }
  return candidates[0].id!
}

/** 子树全体（含自身） */
function subtreeIds(id: number, allMenus: MenuVO[]): Set<number> {
  const childrenOf = new Map<number, MenuVO[]>()
  for (const m of allMenus) {
    if (m.id === undefined) continue
    const list = childrenOf.get(m.parentId) ?? []
    list.push(m)
    childrenOf.set(m.parentId, list)
  }
  const out = new Set<number>([id])
  const walk = (pid: number) => {
    for (const child of childrenOf.get(pid) ?? []) {
      out.add(child.id!)
      walk(child.id!)
    }
  }
  walk(id)
  return out
}

/** 祖先链（不含自身，到根） */
function ancestorIds(id: number, allMenus: MenuVO[]): number[] {
  const byId = new Map(allMenus.filter((m) => m.id !== undefined).map((m) => [m.id!, m]))
  const out: number[] = []
  let cur = byId.get(id)
  while (cur && cur.parentId) {
    const parent = byId.get(cur.parentId)
    if (!parent || parent.id === undefined) break
    out.push(parent.id)
    cur = parent
  }
  return out
}

/**
 * 对一个初始 menuIds 集合执行增量运算。
 * addRefs/removeRefs 为已解析的菜单 id 数组（解析失败会在 resolveMenuRef 阶段抛错）。
 * 不做"结果为空"拦截（那是 CLI 命令层的产品决策，v1.2 设计稿 §4.2）。
 */
export function applyMenuSetOps(
  oldMenuIds: number[],
  addRefs: number[],
  removeRefs: number[],
  allMenus: MenuVO[]
): MenuSetOpResult {
  const old = new Set(oldMenuIds)
  let current = new Set(old)

  // 先做全部 add：勾选 + 子树展开 + 补祖先链
  for (const ref of addRefs) {
    for (const id of subtreeIds(ref, allMenus)) current.add(id)
    for (const anc of ancestorIds(ref, allMenus)) current.add(anc)
  }

  const prunedAncestors: number[] = []
  // 再做全部 remove：减子树 + 沿祖先链收紧
  for (const ref of removeRefs) {
    const sub = subtreeIds(ref, allMenus)
    const cand = new Set([...current].filter((id) => !sub.has(id)))
    // 祖先链收紧：自底向上（ancestorIds 返回近父在前，即已是自底向上顺序）。
    // 判定"祖先子树内是否还有选中节点"时须排除祖先链自身——半选父节点本身在集合里，
    // 但它只是随行标记，不能支撑自己（设计稿 §5.3：子树内已无选中节点→父节点从半选变全不选）。
    const chain = ancestorIds(ref, allMenus)
    const chainSet = new Set(chain)
    for (const anc of chain) {
      const ancSub = subtreeIds(anc, allMenus)
      let anyLeft = false
      for (const id of cand) {
        if (id === anc || chainSet.has(id)) continue
        if (ancSub.has(id)) {
          anyLeft = true
          break
        }
      }
      if (!anyLeft && cand.has(anc)) {
        cand.delete(anc)
        // 仅未点名的祖先才逐个上报（点名 remove 的 ref 由 removed 覆盖）
        if (anc !== ref) prunedAncestors.push(anc)
      }
    }
    current = cand
  }

  const added = [...current].filter((id) => !old.has(id)).sort((a, b) => a - b)
  const removed = [...old].filter((id) => !current.has(id)).sort((a, b) => a - b)
  return { menuIds: [...current].sort((a, b) => a - b), added, removed, prunedAncestors }
}

/** diff 详情（含 name/type 的人类可读行，dry-run 与正式执行同构输出用） */
export interface MenuSetDiffEntry {
  id: number
  name: string
  type: number
}

export function describeMenuIds(ids: number[], allMenus: MenuVO[]): MenuSetDiffEntry[] {
  const byId = new Map(allMenus.filter((m) => m.id !== undefined).map((m) => [m.id!, m]))
  return ids.map((id) => {
    const m = byId.get(id)
    return { id, name: m?.name ?? '(未知菜单)', type: m?.type ?? 0 }
  })
}
