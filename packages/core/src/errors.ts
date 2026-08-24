/** 错误分类 → 退出码（DESIGN.md §6.3） */
export type ExitCategory =
  | 'INTERNAL' // 1
  | 'USAGE' // 2
  | 'CONFIG' // 3
  | 'AUTH' // 4
  | 'UPSTREAM' // 5
  | 'TRANSFORM' // 6
  | 'BATCH_PARTIAL' // 7

export const EXIT_CODES: Record<ExitCategory, number> = {
  INTERNAL: 1,
  USAGE: 2,
  CONFIG: 3,
  AUTH: 4,
  UPSTREAM: 5,
  TRANSFORM: 6,
  BATCH_PARTIAL: 7
}

export interface ErrorCodeSpec {
  code: string
  exit: ExitCategory
  severity: 'fatal' | 'degraded' | 'notice'
  retryable: boolean
  hintTemplate: string
}

/** 错误码注册表：唯一事实源（DESIGN.md §6.4）。模板占位 {x} 由 fillHint 填充。 */
export const ERROR_REGISTRY: Record<string, ErrorCodeSpec> = {
  INTERNAL: {
    code: 'INTERNAL',
    exit: 'INTERNAL',
    severity: 'fatal',
    retryable: false,
    hintTemplate: 'CLI 内部错误。用 --verbose 查看详情并提交 issue。'
  },
  USAGE_INVALID: {
    code: 'USAGE_INVALID',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '{detail}。运行 yudao <命令> --help 查看用法。'
  },
  CONFIG_MISSING: {
    code: 'CONFIG_MISSING',
    exit: 'CONFIG',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '缺少 {field}。在 .env.{profile} 定义 VITE_{field} 或用 --{flag} 指定。'
  },
  PROFILE_NOT_FOUND: {
    code: 'PROFILE_NOT_FOUND',
    exit: 'CONFIG',
    severity: 'fatal',
    retryable: false,
    hintTemplate: 'profile 文件不存在: {file}。检查 --profile 取值或创建该文件。'
  },
  AUTH_NO_CREDENTIAL: {
    code: 'AUTH_NO_CREDENTIAL',
    exit: 'AUTH',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '未找到登录凭据。运行 yudao auth login -u <用户名> --password-stdin'
  },
  AUTH_LOGIN_FAILED: {
    code: 'AUTH_LOGIN_FAILED',
    exit: 'AUTH',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '登录失败（后端返回: {msg}）。检查用户名/密码后用 yudao auth login 重试'
  },
  AUTH_SESSION_EXPIRED: {
    code: 'AUTH_SESSION_EXPIRED',
    exit: 'AUTH',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '会话已过期且自动刷新失败。运行 yudao auth login 重新登录'
  },
  AUTH_TENANT_NOT_FOUND: {
    code: 'AUTH_TENANT_NOT_FOUND',
    exit: 'AUTH',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '租户不存在: {tenant}。用正确的租户名/id 重试'
  },
  NETWORK_ERROR: {
    code: 'NETWORK_ERROR',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: true,
    hintTemplate: '无法连接 {baseUrl}。确认 yudao-server 已启动（curl -s {baseUrl}/system/tenant/get-id-by-name?name=test 应有响应）'
  },
  UPSTREAM_BUSINESS: {
    code: 'UPSTREAM_BUSINESS',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '后端返回 code={code} msg={msg}。查看 yudao-server 日志定位'
  },
  TRANSFORM_INVALID_INPUT: {
    code: 'TRANSFORM_INVALID_INPUT',
    exit: 'TRANSFORM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '第 {line} 行不是合法 JSON: {snippet}。每行一个 JSON 对象（NDJSON）'
  },
  BATCH_PARTIAL_FAILURE: {
    code: 'BATCH_PARTIAL_FAILURE',
    exit: 'BATCH_PARTIAL',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '{failed}/{total} 条失败。重跑失败的行或查看上方每行 envelope 的 error'
  },
  MENU_PARENT_NOT_FOUND: {
    code: 'MENU_PARENT_NOT_FOUND',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '父级不存在: {parent}。先运行 yudao menu tree 确认后用 --parent <id> 重试'
  },
  MENU_PARENT_AMBIGUOUS: {
    code: 'MENU_PARENT_AMBIGUOUS',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '"{parent}" 匹配到 {n} 个菜单。改用 --parent <id> 精确指定'
  },
  MENU_PARENT_IS_BUTTON: {
    code: 'MENU_PARENT_IS_BUTTON',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '按钮不能作为父级。用 yudao menu tree 确认父级是目录或菜单'
  },
  MENU_FIELD_REQUIRED: {
    code: 'MENU_FIELD_REQUIRED',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: 'type={type} 需要 {field}。示例: yudao menu create --type menu --component system/user/index ...'
  },
  MENU_NOT_FOUND: {
    code: 'MENU_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '菜单不存在: {id}。用 yudao menu list 确认 id'
  },
  DICT_TYPE_NOT_FOUND: {
    code: 'DICT_TYPE_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '字典类型不存在: {ref}。用 yudao dict type list 确认'
  },
  MENU_HAS_CHILDREN: {
    code: 'MENU_HAS_CHILDREN',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '菜单 {id} 下有 {n} 个子菜单: {ids}。先删子级，或用 --force --yes 递归删除'
  },
  DICT_TYPE_HAS_DATA: {
    code: 'DICT_TYPE_HAS_DATA',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '字典类型 {type} 下仍有 {n} 条数据。先删数据，或用 --force 连带删除'
  },
  CONFIG_NOT_FOUND: {
    code: 'CONFIG_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '参数不存在: {key}。用 yudao config list 确认'
  },
  // ---- v1.2 租户体系（v1.2 设计稿 §6.2；M6 的 role/user/permission 码随 M6 注册）----
  TENANT_PACKAGE_NOT_FOUND: {
    code: 'TENANT_PACKAGE_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '套餐不存在: {ref}。运行 yudao tenant package list 确认 id/name'
  },
  TENANT_PACKAGE_AMBIGUOUS: {
    code: 'TENANT_PACKAGE_AMBIGUOUS',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '"{ref}" 匹配到 {n} 个套餐。改用数字 id 重试'
  },
  TENANT_PACKAGE_USED: {
    code: 'TENANT_PACKAGE_USED',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '套餐 {name} 仍被 {n} 个租户绑定: {tenants}。先 yudao tenant update <租户> --package <其他套餐> 迁移或删除这些租户'
  },
  TENANT_PACKAGE_MENUS_EMPTY: {
    code: 'TENANT_PACKAGE_MENUS_EMPTY',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '套餐的菜单集合不能为空（清空套餐菜单几乎必然是误操作）。确要空套餐请用 --from-file 提交空 menuIds 数组'
  },
  TENANT_NOT_FOUND: {
    code: 'TENANT_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '租户不存在: {ref}。运行 yudao tenant list 确认'
  },
  TENANT_IS_SYSTEM: {
    code: 'TENANT_IS_SYSTEM',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '租户 {id} 是系统租户（packageId=0），后端禁止修改/删除。系统租户的变更请在系统租户身份下直接操作对应数据'
  },
  MENU_REF_NOT_FOUND: {
    code: 'MENU_REF_NOT_FOUND',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '菜单引用不存在: {ref}。先运行 yudao menu tree 确认（path 是单个菜单自身的 path 值，非全路径链）'
  },
  MENU_REF_AMBIGUOUS: {
    code: 'MENU_REF_AMBIGUOUS',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '"{ref}" 匹配到 {n} 个菜单: {candidates}。改用菜单 id 引用'
  },
  VISIT_TENANT_INVALID: {
    code: 'VISIT_TENANT_INVALID',
    exit: 'CONFIG',
    severity: 'fatal',
    retryable: false,
    hintTemplate: 'visit-tenant-id 配置非法: {value}。须为数字租户 id（--visit-tenant-id / YUDAO_VISIT_TENANT_ID / .env 文件）'
  },
  // ---- v1.2 M6：role / user / permission / tenant（v1.2 设计稿 §6.2）----
  ROLE_NOT_FOUND: {
    code: 'ROLE_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '角色不存在: {ref}。运行 yudao role list 确认'
  },
  ROLE_NAME_AMBIGUOUS: {
    code: 'ROLE_NAME_AMBIGUOUS',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '"{ref}" 匹配到 {n} 个角色。改用角色 id'
  },
  USER_NOT_FOUND: {
    code: 'USER_NOT_FOUND',
    exit: 'UPSTREAM',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '用户不存在: {ref}。运行 yudao user list（跨租户时加 --visit-tenant-id）确认'
  },
  USER_USERNAME_INVALID: {
    code: 'USER_USERNAME_INVALID',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '用户名须匹配 ^[a-zA-Z0-9]{4,30}$: {username}'
  },
  USER_PASSWORD_INVALID: {
    code: 'USER_PASSWORD_INVALID',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '密码长度须 4-16 位。推荐 echo "$PWD" | yudao user create ... --password-stdin'
  },
  TENANT_EXPIRE_TIME_INVALID: {
    code: 'TENANT_EXPIRE_TIME_INVALID',
    exit: 'USAGE',
    severity: 'fatal',
    retryable: false,
    hintTemplate: '--expire-time 无法解析: {value}。支持 2027-12-31 / 2027-12-31T10:00:00 / +30d / 毫秒时间戳'
  }
}

/** core 层唯一错误类型：携带注册表 code 与填充后的 hint */
export class CliError extends Error {
  readonly code: string
  readonly exit: ExitCategory
  readonly severity: 'fatal' | 'degraded' | 'notice'
  readonly retryable: boolean
  readonly hint: string

  constructor(code: string, message: string, vars: Record<string, string | number> = {}) {
    const spec = ERROR_REGISTRY[code]
    if (!spec) throw new Error(`未注册的错误码: ${code}`)
    super(message)
    this.name = 'CliError'
    this.code = spec.code
    this.exit = spec.exit
    this.severity = spec.severity
    this.retryable = spec.retryable
    this.hint = fillTemplate(spec.hintTemplate, vars)
  }

  get exitCode(): number {
    return EXIT_CODES[this.exit]
  }
}

export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m))
}
