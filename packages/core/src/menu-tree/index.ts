import { MenuVO, MenuType, MENU_TYPE_CODES } from '../api/menu.js'
import { CliError } from '../errors.js'

/** type 条件必填矩阵（DESIGN.md §1.3）：字段 → 各 type 是否必填 */
const REQUIRED_FIELDS: Record<MenuType, (keyof MenuVO)[]> = {
  dir: ['name', 'path'],
  menu: ['name', 'path', 'component'],
  button: ['name', 'permission']
}

/** 提交前校验 type 条件必填；违规抛 MENU_FIELD_REQUIRED */
export function validateMenuFields(type: MenuType, menu: Partial<MenuVO>): void {
  for (const field of REQUIRED_FIELDS[type]) {
    const value = menu[field]
    if (value === undefined || value === null || value === '') {
      throw new CliError('MENU_FIELD_REQUIRED', `type=${type} 缺少必填字段 ${String(field)}`, { type, field: String(field) })
    }
  }
}

/**
 * `--parent` 智能解析（DESIGN.md §4.3）：0|缺省→根级；纯数字→id；/开头→path 精确；其余→name 精确。
 * 歧义（多命中）或命中按钮即失败。需要全量菜单列表（调用方负责获取）。
 */
export function resolveParent(parentSpec: string | undefined, allMenus: MenuVO[]): number {
  if (parentSpec === undefined || parentSpec === '' || parentSpec === '0') return 0

  let candidates: MenuVO[]
  if (/^\d+$/.test(parentSpec)) {
    candidates = allMenus.filter((m) => m.id === Number(parentSpec))
    if (candidates.length === 0) {
      throw new CliError('MENU_PARENT_NOT_FOUND', `父级菜单不存在: id=${parentSpec}`, { parent: parentSpec })
    }
  } else if (parentSpec.startsWith('/')) {
    candidates = allMenus.filter((m) => m.path === parentSpec)
    if (candidates.length === 0) {
      throw new CliError('MENU_PARENT_NOT_FOUND', `父级菜单不存在: path=${parentSpec}`, { parent: parentSpec })
    }
  } else {
    candidates = allMenus.filter((m) => m.name === parentSpec)
    if (candidates.length === 0) {
      throw new CliError('MENU_PARENT_NOT_FOUND', `父级菜单不存在: name=${parentSpec}`, { parent: parentSpec })
    }
  }

  if (candidates.length > 1) {
    const sample = candidates
      .slice(0, 5)
      .map((m) => `id=${m.id}(${m.name})`)
      .join(', ')
    throw new CliError('MENU_PARENT_AMBIGUOUS', `"${parentSpec}" 匹配到 ${candidates.length} 个菜单: ${sample}`, {
      parent: parentSpec,
      n: candidates.length
    })
  }

  const parent = candidates[0]
  if (parent.type === 3) {
    throw new CliError('MENU_PARENT_IS_BUTTON', `父级 id=${parent.id}（${parent.name}）是按钮，不能作为父级`, {})
  }
  return parent.id!
}

/** 构建菜单树（parentId=0 为根，DESIGN.md §4.3 menu tree） */
export interface MenuNode {
  menu: MenuVO
  children: MenuNode[]
}

export function buildMenuTree(menus: MenuVO[]): MenuNode[] {
  const byId = new Map<number, MenuNode>()
  for (const m of menus) {
    if (m.id !== undefined) byId.set(m.id, { menu: m, children: [] })
  }
  const roots: MenuNode[] = []
  for (const node of byId.values()) {
    const parent = node.menu.parentId ? byId.get(node.menu.parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const bySort = (a: MenuNode, b: MenuNode) => (a.menu.sort ?? 0) - (b.menu.sort ?? 0) || (a.menu.id ?? 0) - (b.menu.id ?? 0)
  const sortDeep = (nodes: MenuNode[]) => {
    nodes.sort(bySort)
    nodes.forEach((n) => sortDeep(n.children))
  }
  sortDeep(roots)
  return roots
}

/** 渲染缩进树（人类模式，DESIGN.md §4.3 示意稿） */
export function renderTree(nodes: MenuNode[], lines: string[] = [], depth = 0): string[] {
  for (const node of nodes) {
    const { menu } = node
    const indent = '  '.repeat(depth)
    const badge =
      menu.type === MENU_TYPE_CODES.dir
        ? `dir, /${(menu.path ?? '').replace(/^\//, '')}, sort=${menu.sort ?? 0}`
        : menu.type === MENU_TYPE_CODES.menu
          ? `menu, ${menu.component ?? ''}, sort=${menu.sort ?? 0}`
          : `button, ${menu.permission ?? ''}, sort=${menu.sort ?? 0}`
    lines.push(`${indent}[${menu.id}] ${menu.name} (${badge})`)
    renderTree(node.children, lines, depth + 1)
  }
  return lines
}

/** path 规范化：根级以 / 开头、子级不以 / 开头；需纠正时返回 warning（DESIGN.md §4.3） */
export function normalizePath(path: string, parentId: number): { path: string; fixed: boolean } {
  const isRoot = parentId === 0
  if (isRoot && !path.startsWith('/')) return { path: `/${path}`, fixed: true }
  if (!isRoot && path.startsWith('/')) return { path: path.slice(1), fixed: true }
  return { path, fixed: false }
}
