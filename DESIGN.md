# yudao-system-cli 设计文档

> 版本：v1.0 ｜ 日期：2026-08-23 ｜ 状态：**v1 已实现**（M1-M4 全部落地，envelope/退出码以实测为准；实现期差异见 §1.6）
>
> 参考源码：`origin/`（yudao-ui-admin-vue3 前端源码副本，仅作 API 契约参考，不修改）

---

## 目录

1. [背景与上游调研](#1-背景与上游调研)
2. [定位与设计目标](#2-定位与设计目标)
3. [架构与技术选型](#3-架构与技术选型)
4. [命令设计](#4-命令设计)
5. [输出契约](#5-输出契约)
6. [错误模型与退出码](#6-错误模型与退出码)
7. [配置分层与凭据管理](#7-配置分层与凭据管理)
8. [Auth 会话管理](#8-auth-会话管理)
9. [Skill 调度架构](#9-skill-调度架构)
10. [开发流程规范](#10-开发流程规范)
11. [迭代规划](#11-迭代规划)
12. [附录](#12-附录)

---

## 1. 背景与上游调研

### 1.1 要解决的问题

在 yudao（芋道）后台系统的二次开发中，菜单、字典、参数三项基础数据需要频繁增删改查。目前只能通过 Web 管理界面手工操作，存在三个痛点：

- **重复劳动**：每次初始化/同步环境都要在页面上逐条点击；
- **不可脚本化**：没有机器可读的输出，CI 与自动化脚本无从下手；
- **AI Agent 无法介入**：Agent 缺少一个稳定、可解析的调用入口，无法按标准流程代运维。

本 CLI 把这三项管理能力暴露为终端命令，同时满足人类直接使用与 AI Agent 调度两类场景。

### 1.2 上游关键机制表（已验证，设计以此为准）

| 机制 | 事实 | 来源 |
|---|---|---|
| Base URL | `${VITE_BASE_URL}${VITE_API_URL}` = `http://localhost:48080/admin-api` | `.env.local` |
| 租户头 | 所有请求（含 login）带 `tenant-id: <VITE_TENANT_ID>` | `service.ts` 请求拦截器 |
| 认证头 | 登录后 `Authorization: Bearer <accessToken>` | `service.ts` |
| 响应包裹 | HTTP 状态几乎恒为 200，业务码在 body：`{ code, data, msg }` | `service.ts` L146 |
| 成功码 | `code === 0`（`result_code` 默认），个别接口 200 | `service.ts` |
| 过期码 | `code === 401`，访问令牌过期 | `service.ts` L152 |
| 服务器错误 | `code === 500` | `service.ts` L195 |
| 特殊错误 | `code === 901`（前端弹窗提示） | `service.ts` L198 |
| 免 token 白名单 | `/system/auth/login`、`/system/auth/refresh-token` | `service.ts` L36 |
| 分页 | 请求 `{ pageNo, pageSize }`，响应 `{ list, total }` | 各 page 接口 |
| Token 存储 | 前端双令牌（ACCESS_TOKEN / REFRESH_TOKEN）localStorage | `utils/auth.ts` |
| 菜单类型 | `type: 1=目录 / 2=菜单 / 3=按钮` | `utils/constants.ts` |
| 菜单父级 | `parentId: 0` 表示根级；非 0 必须是已存在目录/菜单 id；按钮不能作父级 | `MenuForm.vue` |
| 删除约束 | 菜单有子节点时后端拒绝删除 | 后端行为 |
| 字典双实体 | dict-type（`type` 字符串标识）+ dict-data（`dictType` 字符串关联） | `dict/dict.type.ts`、`dict/dict.data.ts` |

### 1.3 后端 API 端点清单（v1 覆盖范围）

**Auth**

| 端点 | 方法 | 说明 |
|---|---|---|
| `/system/auth/login` | POST | body `{ username, password }`（v1 无 captchaVerification）→ `{ accessToken, refreshToken, expiresTime, userId, ... }` |
| `/system/auth/refresh-token?refreshToken=` | POST | 免 Authorization，返回新 token 对 |
| `/system/auth/logout` | POST | 注销 |
| `/system/auth/get-permission-info` | GET | 用户信息 + 权限 + 菜单 |
| `/system/tenant/get-id-by-name?name=` | GET | 租户名 → 租户 id |

**Menu**

| 端点 | 方法 | 说明 |
|---|---|---|
| `/system/menu/list` | GET | params `name`/`status` 可选；非分页全量 |
| `/system/menu/simple-list` | GET | 精简列表 |
| `/system/menu/get?id=` | GET | 详情 |
| `/system/menu/create` | POST | MenuVO |
| `/system/menu/update` | PUT | MenuVO（含 id） |
| `/system/menu/delete?id=` | DELETE | 有子菜单时后端拒绝 |

MenuVO 字段：`{ id?, name, permission, type, sort, parentId, path, icon, component, componentName, status, visible, keepAlive, alwaysShow }`

字段按 type 条件必填（依据 `MenuForm.vue` 表单规则与脚本逻辑整理）：

| 字段 | type=1 目录 | type=2 菜单 | type=3 按钮 |
|---|---|---|---|
| `name` | 必填 | 必填 | 必填 |
| `sort` / `status` | 必填 | 必填 | 必填 |
| `path` | 必填（根级需以 `/` 开头，子级不以 `/` 开头） | 必填（同左规则） | 不填 |
| `icon` / `visible` / `alwaysShow` | 建议填 | 可选 | 不填 |
| `component` / `componentName` | 不填 | 必填（如 `system/user/index` / `SystemUser`） | 不填 |
| `permission` | 不填 | 建议填 | 必填 |
| `keepAlive` | 不填 | 可选（默认 true） | 不填 |

**Dict Type / Dict Data**

| 端点 | 方法 |
|---|---|
| `/system/dict-type/simple-list`、`/page`、`/get?id=`、`/create`、`/update`、`/delete?id=`、`/delete-list?ids=1,2` | GET/POST/PUT/DELETE |
| `/system/dict-data/simple-list`、`/page`、`/get?id=`、`/type?type=<dictType>`、`/create`、`/update`、`/delete?id=`、`/delete-list` | GET/POST/PUT/DELETE |

DictTypeVO：`{ id, name, type, status, remark }`（`type` 是字符串标识如 `system_user_sex`）
DictDataVO：`{ id, sort, label, value, dictType, status, colorType, cssClass, remark }`

**Config**

| 端点 | 方法 |
|---|---|
| `/infra/config/page`、`/get?id=`、`/get-value-by-key?key=`、`/create`、`/update`、`/delete?id=`、`/delete-list` | GET/POST/PUT/DELETE |

ConfigVO：`{ id, category, name, key, value, type(1=系统内置 2=自定义), visible, remark }`
page 查询参数（前端实际使用）：`pageNo, pageSize, name, key, type, createTime[]`

### 1.4 v1 明确约束（用户已决定）

- 忽略 API 加密（X-Api-Encrypt AES）：按后端关闭设计；
- 忽略登录验证码（captcha）：按后端关闭设计；
- 两者**永久不开发**（原 v1.1 扩展点规划已于 2026-08-24 废除，见 §11）；使用前提为后端保持两项关闭。

## 1.5 假设清单

读不到的信息不猜，以下假设待实现期验证；每条标注影响的设计决策：

| # | 假设 | 影响决策 | 验证结果（2026-08-23 实测） |
|---|---|---|---|
| A1 | 后端登录接口在关闭验证码时，body 不传 `captchaVerification` 也能成功（调研已验证） | §8 login 设计 | ✅ 通过 |
| A2 | `refresh-token` 接口返回结构同 login 的 `data`（新 token 对 + expiresTime） | §8 刷新流程 | ✅ 通过 |
| A3 | 成功码：`code === 0` 成功（个别接口 200）；实现时 `[0, 200]` 均视为成功 | §6 错误分类 | ✅ 通过 |
| A4 | `expiresTime` 为毫秒时间戳，可用作过期预判 | §8 过期预判 | ✅ 通过 |
| A5 | dict-data `page` 接口支持 `dictType` 参数过滤（前端页面以 `dictType` 进入时用 page 查询） | §4 dict data list flags | ✅ 通过（pageSize 上限 200，超出自动翻页） |
| A6 | 批量删除 `delete-list` 后端幂等（不存在 id 忽略） | §4 delete-list 设计 | ⚠️ v1 未实现 delete-list（单条删除已够用） |
| A7 | 本地 yudao-server 恒可用作契约测试环境（48080 端口） | §10 契约测试 | ✅ 通过 |

## 1.6 实现期差异（契约测试实测，以实现为准）

| 差异 | 设计原稿 | 实测事实与实现决策 |
|---|---|---|
| dict-data 专端点 | `list --type` 走 `/system/dict-data/type` | 该端点在本后端 **404**；改走 page + dictType 过滤（pageSize≤200，自动翻页），core/api/dict.ts 有注释 |
| menu create 必填 | MenuVO 字段可选 | 后端实际要求 `status` 等字段必填，空 body 会被拒（"状态不能为空"）；CLI 对 flags 与 NDJSON 输入统一补默认值 |
| config upsert 探测 | page key 精确命中即 update | page 的 key 是模糊匹配；实现为"精确命中才 update，查不到走 create"，page 探测失败不报错 |
| 菜单名唯一性 | 未约定 | 后端强制"已经存在该名字的菜单"（全库重名校验）；同名歧义只能来自种子数据（真库有 87 组重名），无法自建 |
| menu get 不存在的 id | — | 后端返回 code=0 + data:null（不报错）；删除验证须用 menu list 而非 menu get |
| 菜单同名 | — | 真库同名菜单常见（如多个"用户管理"），SKILL.md 明确"指定父级优先用 id" |
| path 解析语义 | `--parent /path` 语义未写明 | path 匹配的是单个菜单自身的 path 字段值（如 `/system`、`user`），**不是全路径链**；`/system/user` 这类链式写法查不到，cli-reference.md 已标注 |

---

## 2. 定位与设计目标

### 2.1 一句话定位

> **yudao-cli：管理芋道后台系统基础数据（菜单 / 字典 / 参数）的双受众命令行工具——人类在终端直接用，AI Agent 按 SKILL.md 调度用。**

"双受众"意味着同一个命令默认对人类友好（表格、进度提示），加 `--json` 后对机器严格（稳定 envelope，逐字段可解析）。两种模式的数据字段一一对应，只是排版不同。

### 2.2 三类使用者画像

| 使用者 | 场景 | 核心诉求 |
|---|---|---|
| 人类开发者 | 本地 48080 环境初始化菜单/字典、排查配置 | 表格输出直观、命令好记、报错告诉下一步做什么 |
| AI Agent（ZCode/Claude Code 等） | 被 SKILL.md 调度，代用户执行"新建菜单→挂按钮→配字典"等 SOP | `--json` 稳定 schema、错误码可分派、token 永不泄漏到 stdout、原子命令可组合 |
| CI / shell 脚本 | 环境同步、备份对比 | 退出码可区分、输出可 `jq`、无交互零卡死 |

### 2.3 非目标（v1 明确不做）

- 不做 API 加密与验证码适配（原 v1.1 规划已废除，要求后端不开启这两项，见 §1.4 与 §11）；
- 不做用户/角色/部门等其余 system 模块（v2 展望）；
- 不做数据导出 Excel（`export-excel` 端点 v1 不接）；
- 不修改 `origin/` 下任何文件；
- 不做交互式向导（所有操作均有非交互等价物，见 D6）。

### 2.4 原则 → 落地方式映射

| 原则 | 落地方式 |
|---|---|
| stdout 只放数据 | 所有进度/警告走 stderr；任何命令可安全 `>` 与 `\|`（§5.1） |
| JSON 是一等公民 | 统一 envelope `{ok, command, data, warnings[], error, meta}`（§5.2） |
| 退出码是失败第一信号 | 7 段退出码 + 批量部分失败专码（§6.3） |
| 无 TTY 零交互 | 非 TTY 自动 `--json`、禁色、绝不等待输入（§5.5） |
| 凭据不泄漏 | token 只存 0600 凭据文件；status 只显示掩码指纹（§7.4） |
| 变更可预演 | 所有写操作支持 `--dry-run`（§4.3） |
| 文档是 help 的展开 | flags 总表与正文示例一一对应，同一概念全工具一套叫法（本文档 §4 即实现蓝本） |

---

## 3. 架构与技术选型

### 3.1 包结构（monorepo，pnpm workspace）

```
yudao-system-cli/
├── origin/                    # yudao-ui-admin-vue3 源码副本（只读参考，不修改）
├── apps/
│   └── cli/                   # CLI 薄壳：参数解析、输出渲染、退出码映射
│       ├── src/
│       │   ├── commands/      # auth / menu / dict / config 命令注册
│       │   ├── render/        # 表格渲染（人类模式）与 envelope 渲染（json 模式）
│       │   └── main.ts        # 入口：装配 core + 渲染
│       └── package.json       # bin: { "yudao": "dist/main.js" }
├── packages/
│   ├── core/                  # 纯逻辑：API 客户端、配置解析、token 生命周期、菜单层级解析
│   │   ├── src/
│   │   │   ├── api/           # 按模块分文件：auth.ts / menu.ts / dict.ts / config.ts
│   │   │   ├── config/        # 配置分层解析（env 文件 → env → flag）
│   │   │   ├── session/       # token 存储、401 刷新、过期预判
│   │   │   ├── menu-tree/     # parentId 解析、type 条件校验、树构建
│   │   │   └── errors.ts      # 错误码注册表（唯一事实源）
│   │   └── package.json       # 零终端依赖、零 CLI 框架依赖
│   └── shared/                # envelope 类型、NDJSON 工具（core 与 cli 共用的纯类型/工具）
├── skills/
│   └── yudao-admin/           # SKILL.md + references/（见 §9）
├── .env.local                 # 环境（已存在，VITE_ 兼容读取）
├── DESIGN.md                  # 本文档
└── pnpm-workspace.yaml
```

依赖方向：`apps/cli → packages/core → packages/shared`，单向。core 不知道"终端"存在——这保证未来加 MCP 端（`apps/mcp`）时 core 原样复用。

### 3.2 技术选型表

| 用途 | 选型 | 理由 | 备选（未选原因） |
|---|---|---|---|
| 语言 | TypeScript（Node ≥ 20，与 origin `package.json` engines 一致） | 与参考前端同生态，VO 类型可直接对齐 `origin/src/api/**` 的 interface；团队上下文可迁移 | Go（单二进制分发好，但与 TS 生态割裂，VO 对齐成本高） |
| CLI 框架 | commander | 成熟、子命令/自定义 help/exitCode 控制齐备；`--help` 输出可完全定制 | cac（能力相近但生态略小）、yargs（配置式风格偏重） |
| HTTP | undici（Node 内置 fetch 的底层，直接用原生 fetch + undici Agent 控超时） | 零额外依赖倾向；超时/keepalive 可编程 | axios（参考前端用它，但 CLI 场景不需要拦截器生态，且依赖更重） |
| 表格渲染 | cli-table3（或自研最小列渲染） | 人类模式表格；列宽自适应 | chalk+手写（维护差） |
| 环境文件 | dotenv | `.env.local` 解析（沿用 VITE_ 变量名兼容读取） | — |
| 构建 | tsup（或 tsc 直出） | 零配置 ESM/CJS 双出，bin 打包友好 | esbuild 裸用（配置成本相同，tsup 更省事） |
| 测试 | vitest + 一个真后端契约层（见 §10.2） | 与 TS 生态一致；契约测试直连 48080 | jest（更重） |
| lint / format | eslint + prettier（共享 config） | 生态默认 | biome（尚新，团队熟悉度未知） |
| 发布 | npm（可选 npx 直跑：`npx yudao-cli`） | Node 生态默认分发路径 | homebrew（v2 视用户量再上） |

### 3.3 选型对双受众的关键影响

- **原生 fetch**：响应解析完全自主，保证 envelope 构造点唯一（`core/api/http.ts` 一处），错误分类不会被框架吞掉；
- **commander**：`exitOverride()` 让我们完全接管退出码——框架默认的"用法错误 exit 1"会被我们改写为 exit 2（见 §6.3）；
- **core 零终端依赖**：Skill/MCP/测试三层共享同一套业务逻辑，行为不会分叉。

---

## 4. 命令设计

### 4.0 命令总览

命令命名风格统一为 `名词 动词`（`auth login`、`menu create`），读操作动词固定 `list/get/tree`，写操作固定 `create/update/delete`。位置参数是操作对象（id 或标识），flag 只放修饰。

| 命令 | 单一职责 | stdout（人类模式） |
|---|---|---|
| `yudao auth login` | 登录并持久化 token | 登录结果一行 + 掩码指纹 |
| `yudao auth logout` | 注销并清除本地凭据 | 确认一行 |
| `yudao auth status` | 显示当前会话与凭据状态 | 会话信息表 |
| `yudao auth whoami` | 显示当前用户与权限概要 | 用户信息表 |
| `yudao menu list` | 菜单全量列表（可过滤） | 表格 |
| `yudao menu tree` | 菜单树（层级视图） | 缩进树 |
| `yudao menu get <id>` | 菜单详情 | 字段表 |
| `yudao menu create` | 新建菜单（含父级智能解析） | 新建结果 |
| `yudao menu update <id>` | 更新菜单 | 更新结果 |
| `yudao menu delete <id>` | 删除菜单（前置子级检查） | 删除结果 |
| `yudao dict type list` | 字典类型列表 | 表格 |
| `yudao dict type get <id\|type>` | 字典类型详情 | 字段表 |
| `yudao dict type create` | 新建字典类型 | 新建结果 |
| `yudao dict type update <id\|type>` | 更新字典类型 | 更新结果 |
| `yudao dict type delete <id\|type>` | 删除字典类型 | 删除结果 |
| `yudao dict data list [--type <dictType>]` | 字典数据列表（可按类型过滤） | 表格 |
| `yudao dict data get <id>` | 字典数据详情 | 字段表 |
| `yudao dict data create` | 新建字典数据 | 新建结果 |
| `yudao dict data update <id>` | 更新字典数据 | 更新结果 |
| `yudao dict data delete <id>` | 删除字典数据 | 删除结果 |
| `yudao config list` | 参数配置列表 | 表格 |
| `yudao config get <key\|id>` | 参数详情 / 按 key 取值 | 字段表或裸值 |
| `yudao config set <key> <value>` | 新建或更新参数（upsert） | 结果 |
| `yudao config delete <id\|key>` | 删除参数 | 删除结果 |
| `yudao version` / `yudao --version` | 版本（机器可读） | `yudao-cli/1.0.0` |

### 4.1 全局 flags

| flag | 说明 | 默认 |
|---|---|---|
| `--json` | 结构化输出（envelope，见 §5.2） | TTY 时 false，非 TTY 自动开启 |
| `--profile <name>` | 环境名（local/test），对应 `.env.local` / `.env.test` | `local` |
| `--base-url <url>` | 覆盖后端地址（不含 /admin-api） | 来自 env 链 |
| `--api-url <path>` | 覆盖 API 前缀 | `/admin-api` |
| `--tenant-id <id>` | 覆盖租户 id | 来自 env 链 |
| `--timeout <ms>` | HTTP 超时 | 15000 |
| `--verbose` | stderr 输出详细日志（含请求/响应摘要） | false |
| `--quiet` | stderr 仅输出错误 | false |
| `--no-color` | 禁色（同时尊重 NO_COLOR 环境变量） | 自动 |
| `--version` | 版本 | — |

### 4.2 auth 命令组

#### `yudao auth login`

```
用法: yudao auth login [options]

登录 yudao 后端，持久化 token 到凭据文件（见 §7.4）。

Options:
  -u, --username <name>     用户名（缺省时按优先级取 env/配置）
  -p, --password <pwd>      密码（注意: 会进入 shell 历史，推荐用 stdin 方式）
  --password-stdin          从 stdin 读密码（echo $PWD | yudao auth login -u admin --password-stdin）
  --tenant <name|id>        租户名或 id；给名字时先调 get-id-by-name 换 id
  --token <accessToken>     直接注入 accessToken 建立会话（跳过用户名密码；无自动刷新，失效后重新注入或密码登录）
  --show-token              登录成功后打印 accessToken（仅调试用；会暴露凭据，脚本勿用）
```

行为：
1. 凭据收集优先级：flag > env（`YUDAO_USERNAME`/`YUDAO_PASSWORD`）> 交互式提示（仅 TTY；非 TTY 且无来源 → exit 4 + hint）。
2. 登录成功 → 写凭据文件（0600），stdout 输出用户与 token 掩码指纹。
3. 登录失败（业务码非 0）→ exit 4，error.code = `AUTH_LOGIN_FAILED`。
4. `--token` 注入模式优先于用户名/密码：先落盘占位凭据，再调 `get-permission-info` 验证并补全 userId/username，失败则清除凭据报错。凭据标记 `tokenOnly=true`：无 refreshToken，`expiresTime` 为远期占位（禁用过期预判刷新），token 失效由 401 兜底清除；`auth status` 相应显示"未知（--token 注入不携带过期信息）"。

示例：

```bash
# 人类：交互输密码（仅 TTY）
yudao auth login -u admin

# 脚本/CI：stdin 传密码，避免进 shell 历史
echo "$YUDAO_PASSWORD" | yudao auth login -u admin --password-stdin --json

# 指定租户名
yudao auth login -u admin --tenant 芋道源码

# 注入现成 accessToken（如从 CI 环境变量获得）
yudao auth login --token "$YUDAO_ACCESS_TOKEN" --json
```

#### `yudao auth logout`

调用后端 logout（尽力而为，失败不阻塞本地清除），随后删除本地凭据文件。

```bash
yudao auth logout
yudao auth logout --json
```

#### `yudao auth status`

一切排障的第一步。显示：当前 profile、base-url、tenant-id、token 来源（凭据文件路径）、accessToken/refreshToken 掩码指纹、过期时间、是否需要刷新。**绝不输出 token 明文。**

```bash
yudao auth status
yudao auth status --json   # data: { profile, baseUrl, tenantId, tokenSource, accessTokenMasked, refreshTokenMasked, expiresTime, expired, refreshable }
```

#### `yudao auth whoami`

调 `get-permission-info`，输出用户与权限概要。

```bash
yudao auth whoami --json   # data: { user: {...}, permissions: [...], roles: [...] }
```

### 4.3 menu 命令组（核心难点：层级）

#### 菜单字段 flags（create/update 共用）

| flag | 对应字段 | 说明 |
|---|---|---|
| `--name <n>` | name | 必填 |
| `--type <dir\|menu\|button>` | type | 必填；`dir`=1 `menu`=2 `button`=3（CLI 用词，不裸传数字） |
| `--parent <id\|path\|name\|0>` | parentId | 智能解析（见下）；缺省或 `0` 为根级 |
| `--sort <n>` | sort | 默认 0 |
| `--path <p>` | path | dir/menu 必填；根级须以 `/` 开头，子级不得以 `/` 开头（CLI 预校验并自动纠正 + warning） |
| `--icon <icon>` | icon | dir 建议 |
| `--component <c>` | component | menu 必填（如 `system/user/index`） |
| `--component-name <cn>` | componentName | menu 建议（如 `SystemUser`） |
| `--permission <p>` | permission | button 必填；menu 建议 |
| `--status <enable\|disable>` | status | `enable`=0 `disable`=1；默认 enable |
| `--visible` / `--no-visible` | visible | 默认显示 |
| `--keep-alive` / `--no-keep-alive` | keepAlive | 默认缓存 |
| `--always-show` / `--no-always-show` | alwaysShow | 默认显示 |
| `--from-file <file>` | — | 从 JSON 文件读完整 MenuVO（批量/声明式创建） |
| `--dry-run` | — | 校验并打印将要提交的 body，不落库 |

#### `--parent` 智能解析规则（按顺序判定，全部失败则 exit 2 并 hint 候选）

1. `0` 或缺省 → 根级（parentId=0）；
2. 纯数字 → 视为菜单 id，直接使用（若 `menu get` 不存在 → exit 5 + hint）；
3. 以 `/` 开头 → 按 path 精确匹配（多命中 → exit 2，hint 列出候选）；
4. 其他 → 按 name 精确匹配（多命中 → exit 2，hint 列出候选）。

解析为隐式读操作（调 `menu/list`），进度走 stderr。解析成功后 CLI 额外校验：目标父级 type=3（按钮）→ 拒绝（exit 2），符合后端约束。

#### `yudao menu list`

```
Options:
  --name <keyword>     按名称模糊过滤（透传后端）
  --status <s>         enable/disable 过滤（透传后端）
  --type <t>           dir/menu/button 过滤（CLI 侧过滤，后端 list 不支持 type 参数）
  --parent <id|path|name>  只看某父级下的子菜单（CLI 侧过滤）
```

非分页接口，返回全量。

#### `yudao menu tree`

以 `menu/list` 全量为基础构建树（parentId=0 为根），输出缩进树（人类）或嵌套 JSON（`--json`）。

```
Options:
  --type <t>           过滤某类型的节点（保留其祖先链）
```

人类模式示意（示意稿，实现后回填实测输出）：

```
[1] 系统管理            (dir, /system, sort=1)
  [100] 用户管理         (menu, system/user/index, sort=1)
    [1001] 用户查询      (button, system:user:list, sort=1)
```

#### `yudao menu get <id>`

输出完整 MenuVO 字段表；`--json` 时 data 为 MenuVO 原样。

#### `yudao menu create`

```bash
# 目录：挂在根级
yudao menu create --type dir --name 报表中心 --path /report --icon ep:pie-chart

# 菜单：挂在"报表中心"下（按 name 解析父级）
yudao menu create --type menu --name 销售报表 --parent 报表中心 \
  --path sales --component report/sales/index --component-name ReportSales \
  --permission report:sales:list

# 按钮：挂在"销售报表"下（按 path 解析父级）
yudao menu create --type button --name 销售导出 --parent /report/sales \
  --permission report:sales:export

# 声明式批量（--from-file）
yudao menu create --from-file menus.json --dry-run
```

CLI 在提交前做 type 条件必填校验（§1.3 表），缺项 → exit 2，error.hint 指明缺什么与示例。

#### `yudao menu update <id>`

只传要改的 flag（补丁语义）；未传字段不动。`--from-file` 时为全量替换语义。

```bash
yudao menu update 1001 --name 用户查询V2 --sort 2
yudao menu update 100 --no-visible
```

#### `yudao menu delete <id>`

删除前 CLI 先查子级：存在子菜单 → exit 5（`MENU_HAS_CHILDREN`），hint 列出子 id 与"先删子级或用 --force"；`--force` 递归删除子级（需 TTY 确认，非 TTY 需配 `--yes`）。

```bash
yudao menu delete 1001
yudao menu delete 100 --force --yes   # 递归删（自底向上）
```

### 4.4 dict 命令组

dict-type 与 dict-data 是两个实体，命令分两组；位置参数统一支持 `id` 或 `type` 字符串（dict-data 只支持 id）。

#### `yudao dict type ...`

```
yudao dict type list [--name <keyword>] [--status <s>] [--all]   # --all 走 simple-list 全量（默认走 page 前 100 条）
yudao dict type get <id|type>
yudao dict type create --name <n> --type <t> [--status <s>] [--remark <r>]
yudao dict type update <id|type> [--name] [--status] [--remark]
yudao dict type delete <id|type> [--force]
```

`delete` 前置检查：该 type 下仍有 dict-data → warning（默认阻塞，exit 5 `DICT_TYPE_HAS_DATA`；`--force` 先删数据再删类型）。

#### `yudao dict data ...`

```
yudao dict data list [--type <dictType>] [--label <keyword>] [--status <s>] [--page-no] [--page-size]
yudao dict data get <id>
yudao dict data create --type <dictType> --label <l> --value <v> [--sort] [--color <default|primary|success|warning|danger|info>] [--css-class] [--status] [--remark]
yudao dict data update <id> [--label] [--value] [--sort] [--color] [--status] [--remark]
yudao dict data delete <id>
```

`list --type` 优先走 `/system/dict-data/type`（专端点，非分页全量该类型）；不带 `--type` 走 page 分页。

```bash
# 完整建一个字典：类型 + 两条数据
yudao dict type create --name 用户性别 --type system_user_sex_v2
yudao dict data create --type system_user_sex_v2 --label 男 --value 1 --color primary
yudao dict data create --type system_user_sex_v2 --label 女 --value 2 --color danger
```

### 4.5 config 命令组

```
yudao config list [--name <keyword>] [--key <keyword>] [--type <builtin|custom>] [--page-no] [--page-size]
yudao config get <key|id>          # key 时走 get-value-by-key；--json 时 data 为 { key, value } 或 ConfigVO
yudao config set <key> <value> [--name <n>] [--category <c>] [--visible|--no-visible] [--remark <r>]
                                   # upsert：key 已存在则 update，不存在则 create
yudao config delete <id|key> [--force]   # key 时先查再删；builtin(type=1) 默认拒绝，--force 才删
```

`config get <key>` 的人类模式输出裸值（便于 `$(yudao config get some.key)` 嵌套）；`--json` 模式 data 为 `{ key, value }`。

```bash
# 脚本取值
VALUE=$(yudao config get infra.api.access-log.enable)
echo "$VALUE"   # -> true
```

### 4.6 输入三形态（D2）

以 `menu create` 为例：
1. **flags**：如上；
2. **stdin**：`--from-file -` 从 stdin 读 JSON（`cat menus.json | yudao menu create --from-file -`）；
3. **批量**：`--from-file` 接 NDJSON（每行一个 MenuVO），逐行处理逐行出 envelope（见 §5.4）。

### 4.7 管道组合示例

```bash
# 人类：树里找菜单 id
yudao menu tree | grep 销售报表

# Agent/脚本：列出某父级下全部按钮并提取 id（jq 友好）
yudao menu list --parent /report/sales --type button --json \
  | jq -r '.data[] | "\(.id)\t\(.name)"'

# 备份字典类型 → 文件（stdout 纯数据，可重定向）
yudao dict type list --all --json > dict-types-backup.json

# 批量创建菜单（NDJSON in，NDJSON out，逐行 envelope）
cat menus.ndjson | yudao menu create --from-file - --json

# CI：先确认会话可用再干活
yudao auth status --json | jq -e '.data.expired == false' || yudao auth login -u admin --password-stdin
```

### 4.8 AI Agent 调用示例（完整 SOP 片段）

```bash
# 1. 探测环境 + 确认会话
yudao auth status --json
# → { "ok": true, "data": { "expired": true, ... } } → 需要刷新或重登

# 2. 新建菜单前先确认父级存在（SKILL.md SOP 第一步）
yudao menu tree --json | jq '.data[] | select(.name == "系统管理")'

# 3. 创建按钮（父级用 path 精确指定，避免同名歧义）
yudao menu create --type button --name 用户新增 --parent /system/user \
  --permission system:user:create --json
# → { "ok": true, "command": "menu create", "data": { "id": 1039, ... } }
```

---

## 5. 输出契约

### 5.1 通道纪律

- **stdout**：只放数据与产物（表格 / envelope / 裸值）。任何命令可安全重定向与管道。
- **stderr**：进度（"正在解析父级…/菜单树…"）、警告、verbose 日志、批处理汇总统计。
- 凭据永不出现在任一通道与产物文件（`--show-token` 是唯一显式例外，且 help 中标注风险）。

### 5.2 `--json` envelope（统一 schema）

成功：

```json
{
  "ok": true,
  "command": "menu list",
  "data": [ { "id": 100, "name": "用户管理", "type": 2, "...": "..." } ],
  "warnings": [],
  "error": null,
  "meta": { "version": "1.0.0", "profile": "local", "baseUrl": "http://localhost:48080/admin-api", "elapsedMs": 132 }
}
```

失败：

```json
{
  "ok": false,
  "command": "menu create",
  "data": null,
  "warnings": [],
  "error": {
    "code": "MENU_PARENT_NOT_FOUND",
    "severity": "fatal",
    "message": "找不到父级菜单：报表中心（按 name 匹配 0 条）",
    "hint": "先运行 `yudao menu tree` 确认父级名称或 path，然后用 --parent <id> 重试",
    "retryable": false
  },
  "meta": { "version": "1.0.0", "profile": "local", "elapsedMs": 89 }
}
```

规则：
- 失败 envelope 输出到 **stdout**（唯一出口，全文档一致）：退出码已是失败第一信号，stdout 的 envelope 供 Agent 解析 error.code 分派处置；stderr 同时打印人类可读的一行摘要。
- 人类模式与 json 模式的 data 字段一一对应（字段名与取值完全相同，仅排版不同）。
- `meta.version` 携带版本号供排障（D8）。

### 5.3 表格 vs json 默认策略

| 条件 | stdout 模式 | 依据 |
|---|---|---|
| TTY 且未指定 | 表格（人类可读） | 人类默认 |
| 非 TTY 且未指定 | 自动 `--json` | 脚本/Agent 安全默认 |
| 显式 `--json` | envelope（覆盖 TTY 检测） | — |
| TTY + `NO_COLOR` | 表格无色 | 尊重 NO_COLOR |
| `config get <key>` | 人类模式输出裸值 | 便于命令替换 `$(...)` |

本 CLI v1 无二进制输出命令（export-excel 不在范围），不涉及"二进制 × 自动 json"豁免；v2 若引入导出，将定义 `--output <file>` 落盘 + stdout 只出 envelope 的豁免规则。

### 5.4 批量输出（NDJSON）

`--from-file`（或 `-`）接 NDJSON 时：stdout 每行一个独立 envelope，额外带 `input` 回显字段：

```json
{"ok": true, "command": "menu create", "input": {"name": "销售报表"}, "data": {"id": 1038}, "warnings": [], "error": null, "meta": {...}}
{"ok": false, "command": "menu create", "input": {"name": "销售导出"}, "data": null, "warnings": [], "error": {"code": "MENU_PARENT_IS_BUTTON", "...": "..."}, "meta": {...}}
```

- 默认 `--keep-going`（单条失败不中断，行内 envelope 记录错误）；
- 汇总统计走 stderr：`完成 5，成功 4，失败 1`；
- 整体退出码：全成功 0，部分失败 **7**（BATCH_PARTIAL_FAILURE，见 §6.3）。

### 5.5 TTY 检测与交互豁免

- 非 TTY：自动 `--json`、禁色、零交互——密码缺失直接 exit 4 + hint，绝不等待输入；
- TTY：`auth login` 可交互提示密码；`menu delete --force` 需确认；两者的非交互等价物分别是 `--password-stdin` 与 `--yes`。

---

## 6. 错误模型与退出码

### 6.1 结构化错误

每个错误携带五元组 `{ code, severity, message, hint, retryable }`（见 §5.2 失败样例）。hint 必须是"下一步可执行动作"（含具体命令），不是错误的同义反复。

message 文案规范（人类可读 + json 可解析并存）：message 本体是完整中文句子（含关键标识如菜单名/id），json 消费者只用 code/hint 分派，不解析 message 文本。

### 6.2 严重性三级

| 级别 | 定义 | 行为 |
|---|---|---|
| fatal | 核心产物不可得 | 立即停止 + 非零退出 |
| degraded | 核心 OK、附属失败 | exit 0 + warnings[]（如 update 成功但 icon 建议缺失仅提示） |
| notice | 改进建议 | 仅 verbose/人类模式显示 |

各命令的"核心产物"：list/get/tree = 数据本身；create/update/delete = 变更确认；`menu delete` 的子级检查失败属 fatal（核心动作未达成）。

### 6.3 退出码表

| 退出码 | 类别 | 典型错误码 |
|---|---|---|
| 0 | 成功（含 degraded） | — |
| 1 | 内部错误（未预期异常） | INTERNAL |
| 2 | 用法错误（参数缺失/非法、父级解析歧义） | USAGE_INVALID, MENU_PARENT_AMBIGUOUS |
| 3 | 配置错误（base-url 缺失、env 文件不可读、profile 不存在） | CONFIG_MISSING, PROFILE_NOT_FOUND |
| 4 | 认证错误（登录失败、token 过期且刷新失败、无凭据） | AUTH_LOGIN_FAILED, AUTH_SESSION_EXPIRED, AUTH_NO_CREDENTIAL |
| 5 | 上游/业务错误（后端 code!=0，如菜单名重复、有子级不能删） | UPSTREAM_BUSINESS, MENU_HAS_CHILDREN, MENU_NAME_DUPLICATE |
| 6 | 转换错误（--from-file JSON 解析失败、字段类型不符） | TRANSFORM_INVALID_INPUT |
| 7 | 批量部分失败（NDJSON 模式专属） | BATCH_PARTIAL_FAILURE |

commander 的用法错误默认退出 1，实现时用 `exitOverride()` 统一改映射到 2（§3.3）。

### 6.4 错误码注册表（core/errors.ts，唯一事实源）

每个 code 注册：`{ code, exitCategory, severity, retryable, hintTemplate }`。v1 注册表（节选，实现期补全）：

| code | 退出码 | retryable | hint 模板 |
|---|---|---|---|
| AUTH_NO_CREDENTIAL | 4 | false | `未找到登录凭据。运行 yudao auth login -u <用户名> --password-stdin` |
| AUTH_LOGIN_FAILED | 4 | false | `用户名或密码错误（后端返回: {msg}）。用 yudao auth login 重试` |
| AUTH_SESSION_EXPIRED | 4 | false | `会话已过期且自动刷新失败。运行 yudao auth login 重新登录` |
| CONFIG_MISSING | 3 | false | `缺少 {field}。在 .env.local 定义 VITE_BASE_URL 或用 --base-url 指定` |
| MENU_PARENT_NOT_FOUND | 2 | false | `父级不存在: {parent}。先运行 yudao menu tree 确认后用 --parent <id> 重试` |
| MENU_PARENT_AMBIGUOUS | 2 | false | `"{parent}" 匹配到 {n} 个菜单。改用 --parent <id> 或 --parent /path 精确指定` |
| MENU_PARENT_IS_BUTTON | 2 | false | `按钮不能作为父级。用 yudao menu tree 确认父级是目录或菜单` |
| MENU_FIELD_REQUIRED | 2 | false | `type={type} 需要 {field}。示例: yudao menu create --type menu --component system/user/index ...` |
| MENU_HAS_CHILDREN | 5 | false | `菜单 {id} 下有 {n} 个子菜单: {ids}。先删子级，或用 --force --yes 递归删除` |
| DICT_TYPE_HAS_DATA | 5 | false | `字典类型 {type} 下仍有 {n} 条数据。先删数据，或用 --force 连带删除` |
| UPSTREAM_BUSINESS | 5 | 视 code | `后端返回 code={code} msg={msg}。查看 yudao-server 日志定位` |
| NETWORK_ERROR | 5 | true | `无法连接 {baseUrl}。确认 yudao-server 已启动: curl -s {baseUrl}/system/tenant/get-id-by-name?name=test` |
| TRANSFORM_INVALID_INPUT | 6 | false | `第 {line} 行不是合法 JSON: {snippet}。每行一个 JSON 对象（NDJSON）` |
| BATCH_PARTIAL_FAILURE | 7 | false | `{failed}/{total} 条失败。重跑失败的行或查看上方每行 envelope 的 error` |

### 6.5 重试纪律

- 自动重试：仅 `retryable: true`（NETWORK_ERROR 超时/连接拒绝），最多 2 次，指数退避（500ms/1500ms）；
- 业务 401 触发的 token 刷新属"单次重放"不属于重试（§8.3）；
- 凭据/权限/用法错误绝不重试。

---

## 7. 配置分层与凭据管理

### 7.1 优先级链（唯一且可背诵）

```
flag（最高）
  > 进程环境变量（YUDAO_*）
  > profile env 文件（.env.local / .env.test，兼容读 VITE_*）
  > 用户配置文件（~/.config/yudao-cli/config.json，可选）
  > 默认值（最低）
```

### 7.2 环境变量命名

| 变量 | 作用 | 兼容读取（env 文件内） |
|---|---|---|
| `YUDAO_BASE_URL` | 后端地址（不含 /admin-api） | `VITE_BASE_URL` |
| `YUDAO_API_URL` | API 前缀 | `VITE_API_URL` |
| `YUDAO_TENANT_ID` | 租户 id | `VITE_TENANT_ID` |
| `YUDAO_USERNAME` / `YUDAO_PASSWORD` | 登录凭据（CI 用） | — |
| `YUDAO_PROFILE` | 默认 profile | — |

兼容规则：profile env 文件内 `VITE_BASE_URL` 会被读取并映射为 base-url（仅 env 文件层兼容；进程环境变量层只认 `YUDAO_*`，避免与前端构建工具冲突）。`--cwd` 类锚点 flag 本 CLI 不需要（无项目级写盘），`--profile` 在 env 文件加载之前生效（决定读哪个文件）。env 文件查找自 cwd 向上逐级（同 git 查找 `.git`，命中最近一个），全局安装的 bin 在仓库任意子目录运行均可命中根级 `.env.local`。

### 7.3 多 profile

- `.env.local`（默认）→ profile `local`；`.env.test` → profile `test`；
- `yudao --profile test auth status` 切换整套环境；
- 凭据按 profile 隔离（§7.4 文件名含 profile），多环境并存不互踩。

### 7.4 凭据文件

- 路径：`~/.config/yudao-cli/credentials-<profile>.json`（macOS/Linux 遵循 XDG；Windows 走 `%APPDATA%`，实现用 env-paths 语义不硬编码 `~/.config`）；
- 权限：0600（创建即设，发现权限过宽时 warning 提示修复）；
- 内容：`{ profile, baseUrl, tenantId, accessToken, refreshToken, expiresTime, userId, username, savedAt }`；
- **永不**出现在：stdout/stderr/错误信息/产物文件；`auth status` 只显示来源路径 + 掩码指纹（前 6 后 4，如 `abcd12…wxyz`）；
- 项目 `.yudao/` 目录 v1 不用（避免误提交风险；需要项目级共享时 v2 再评估，gitignore 模板已含 `.env.*` 场景提示）。

---

## 8. Auth 会话管理

### 8.1 生命周期总览

```
login → 持久化 token 对 → 每次请求前过期预判 → (临近过期|401) → refresh（单次）→ 重放原请求
                                                            ↘ refresh 失败 → 清凭据 → exit 4 + 引导重登
```

### 8.2 过期预判

凭据文件存 `expiresTime`（毫秒时间戳）。每次 API 调用前：
- 剩余 > 120s：直接用；
- 剩余 ≤ 120s：先 refresh 再发请求（stderr 提示一次"访问令牌临近过期，已自动刷新"）。

### 8.3 401 自动刷新（单次重试，无并发队列）

CLI 是单请求串行模型，不需要前端的并发请求队列。流程：

1. 请求收到 `code === 401`；
2. 若本请求已是刷新后的重放 → 判定 refresh 无效，清凭据，exit 4（AUTH_SESSION_EXPIRED）；
3. 否则调 `/system/auth/refresh-token?refreshToken=<rt>`（免 Authorization，带 tenant-id）；
4. 成功 → 更新凭据文件 → 用新 accessToken 重放原请求（仅一次）；
5. 失败 → 清凭据 → exit 4，hint 引导 `yudao auth login`。

刷新接口自身返回 401（refreshToken 也过期，对应前端"刷新令牌已过期"忽略列表场景）→ 同 5 处理。

### 8.4 加密/验证码扩展点（已废除，不开发）

**2026-08-24 用户决策：废除原 v1.1 规划，永久不开发** API 加密与登录验证码适配。原设计的 `RequestInterceptor` 链位与 `captchaProvider` 接口**实际从未落地**（代码中不存在，v1.0 的 `http.ts` 无拦截器链）。使用本工具的前提：后端不开启 X-Api-Encrypt 加密与登录验证码（默认即关闭）。前端参考实现的契约研究归档于 `.scratch/v1.1/issues/`（01/03 已解决，供未来万一重开时复用）。

---

## 9. Skill 调度架构

### 9.1 Skill 定位

Skill 教 Agent **调度** CLI，不是复述 flag 文档。主体是"场景 → 命令序列"映射；flag 细节放 `references/cli-reference.md`。

### 9.2 SKILL.md 结构

```markdown
---
name: yudao-admin
description: >
  通过 yudao-cli 管理芋道(yudao)后台系统的菜单/字典/参数基础数据。
  适用：用户要求新建/修改/删除菜单、按钮、字典、参数配置，或查询系统
  基础数据结构。触发词：yudao、芋道、菜单、字典、参数配置、权限按钮。
  负例（不要激活）：用户只是问 yudao 源码问题、要改前端代码、操作用户
  /角色/部门（本 skill v1 不覆盖，直接说明不支持）。
---

# 操作总则（行为纪律）
1. 一律加 --json，解析 envelope（.ok / .error.code），不抓自由文本
2. 任何写操作前先读后写：menu tree/list 确认现状，--dry-run 预演
3. 按 error.code 分派：AUTH_* → 提示用户重新登录；MENU_PARENT_* → 重新解析父级；其余 → 原样转述 message+hint
4. degraded（ok=true 且有 warnings）如实告知，不虚构数据
5. 绝不回显 token：不调用 --show-token，不引用 auth status 的指纹之外字段
6. 优先原子命令（menu get 而非 menu list 全量）节省上下文

# 场景 → 命令序列
（见 §9.3 映射表，每条含前置检查与后置验证）
```

### 9.3 场景 → 序列映射表（SKILL.md 主体）

| 场景 | 序列 |
|---|---|
| 环境探测/首次使用 | `yudao auth status --json` → expired/无凭据 → 提示用户 `yudao auth login`（或引导传 `--password-stdin`）→ `yudao auth whoami --json` 确认权限 |
| 新建菜单（目录/菜单/按钮） | ① `yudao menu tree --json` 确认父级存在且非按钮 ② `yudao menu create ... --dry-run --json` 预演 ③ 正式 create ④ `yudao menu get <新id> --json` 回读验证 |
| 删除菜单 | ① `yudao menu get <id> --json` ② 尝试 delete → 若 MENU_HAS_CHILDREN → 向用户确认后 `--force --yes` ③ `yudao menu tree --json` 验证 |
| 新建字典（类型+数据） | ① `yudao dict type list --json` 查重 ② create type ③ 逐条 create data ④ `yudao dict data list --type <t> --json` 验证 |
| 查/改参数 | ① `yudao config get <key> --json` ② `yudao config set <key> <v>` ③ 回读验证 |
| 排障入口 | 一律从 `yudao auth status --json` 开始 → 按 §6.4 注册表 hint 逐步执行 |

### 9.4 references/ 清单

| 文件 | 内容 |
|---|---|
| `cli-reference.md` | 全命令 flags 总表（从本文档 §4 生成，实现后与 `--help` 实测同步） |
| `recipes.md` | 管道配方（备份/批量/jq 用法，含 §4.7 示例） |
| `troubleshooting.md` | 按退出码 1-7 组织的排查路径（从 §6.3/6.4 生成） |
| `boundaries.md` | 边界：何时改用 Web 管理界面/直接调 API（如需要富文本、文件上传、验证码交互的场景） |

### 9.5 CLI 输出如何被 Agent 消费

- 唯一入口：`--json` envelope。Agent 判 `ok` → 取 `data`；判 `error.code` → 查 troubleshooting 分派；
- NDJSON 批量输出逐行可解析，Agent 可流式消费长任务；
- `meta.version` 用于 Agent 检测 CLI 版本差异（如 hint 文案变化）。

### 9.6 安全边界

- token 明文只在凭据文件与 HTTP 头；CLI 的所有 stdout/stderr/错误路径经 core 层统一过滤，`--show-token` 是唯一显式例外且 help 标注风险；
- Skill 明文纪律：不调 `--show-token`；不将凭据文件内容读入上下文；`auth status` 只取掩码指纹字段。

---

## 10. 开发流程规范

### 10.1 版本与提交

- SemVer；v1 发布 `1.0.0`；
- CHANGELOG.md（Keep a Changelog 格式）随每次发布更新；
- commit message：Conventional Commits（feat/fix/docs/...）。

### 10.2 测试策略（三层）

| 层 | 范围 | 工具 | 运行时机 |
|---|---|---|---|
| 单元测试 | core 纯逻辑：`--parent` 解析、type 条件校验、配置优先级链、envelope 构造、错误码注册表完整性 | vitest（mock HTTP） | 每次 commit（pre-push） |
| 契约测试 | 直连本地 48080 真后端：login → CRUD 全链路（真实租户/真实菜单数据） | vitest + `YUDAO_CONTRACT_TEST=1` 开关 | 本地按需 / CI 每夜（有常驻后端时） |
| E2E smoke | bin 真进程：`yudao --version`、`yudao auth status --json` 退出码与 envelope schema 校验 | vitest + execa | CI 每次（无需后端，校验"无凭据 → exit 4"路径） |

契约测试注意：
- 测试数据隔离：菜单/字典用 `cli-test-` 前缀命名，afterEach 清理（delete 递归）；
- 不动真实业务数据：菜单契约测试只在根级建临时目录挂载，不触碰系统管理树；
- 后端不可用时契约层自动 skip（探测 `GET /system/tenant/get-id-by-name?name=__healthcheck__` 返回 401/0 均算在线——只验连通性）。

### 10.3 lint / format / CI

- eslint + prettier；GitHub Actions 当前包含 `lint`、Node 20/22 矩阵的 `test`，以及仅通过 `workflow_dispatch` 触发的 `contract` job；`test` 包含单测和无需后端的 E2E smoke，契约测试在后端不可达时自动 skip；
- Node 矩阵：20 / 22；
- 覆盖率：core 包 statements ≥ 85%（menu-tree 解析与 errors 注册表要求 100% 分支覆盖）。

### 10.4 发布流程

npm 发布由 `.github/workflows/publish.yml` 执行，只有推送 `v<x.y.z>` tag 才会触发，普通 main push 和 Pull Request 不会发布。启用前需在 GitHub 仓库 Actions Secret 中配置 npm granular publish token：`NPM_TOKEN`。

1. 将 `packages/shared`、`packages/core`、`apps/cli` 三个 manifest 的版本统一更新，并更新 CHANGELOG；
2. 创建并推送匹配的 `v<x.y.z>` tag；workflow 严格校验 tag 与三个 package version 一致；
3. workflow 执行 `pnpm build`、`pnpm test`、`node apps/cli/dist/main.js --version` / `--help` 以及 CLI tarball 内容检查；
4. 使用 pnpm workspace 依赖图按 `@yudao-cli/shared` → `@yudao-cli/core` → `yudao-system-cli` 顺序发布，`workspace:*` 会在打包时改写为实际版本，三个包均只发布 `dist`；
5. CLI 包名为 `yudao-system-cli`，安装后提供 `yudao` bin。发布失败时不会继续上传后续包；已存在的同名同版本由 pnpm 跳过。

### 10.5 目录内开发纪律

- `origin/` 永远只读（.gitignore 已排除），任何 CLI 代码不得 import origin 内模块——契约对齐靠"手工转录 interface + 契约测试守护"；
- API 端点若与 origin 源码冲突，以契约测试对真后端的结果为准，并在 core/api 内注释标注差异。

---

## 11. 迭代规划

### M1：骨架与 auth（可演示：登录/刷新/状态）

范围：monorepo 搭建、core 配置分层、envelope/退出码骨架、`auth login/logout/status/whoami`、e2e smoke。
**DoD**：
- `yudao auth login --password-stdin --json` 对本地 48080 真实登录成功，凭据文件 0600；
- 手动使 accessToken 过期后任一命令自动刷新并成功重放；
- 无凭据时 `yudao auth status` exit 4，envelope 含 hint；
- e2e smoke job 绿。

### M2：menu 全量命令（可演示：一条龙建三级菜单）

范围：`menu list/tree/get/create/update/delete`、`--parent` 智能解析、type 条件校验、`--force` 递归删、`--from-file` NDJSON 批量。
**DoD**：
- "目录→菜单→按钮"三级一条龙创建脚本通过契约测试（含按 name/path/id 三种父级指定方式）；
- `MENU_PARENT_AMBIGUOUS`/`MENU_PARENT_IS_BUTTON`/`MENU_HAS_CHILDREN` 三个错误路径契约测试覆盖；
- 批量 10 条 NDJSON（含 2 条故意失败）→ exit 7，逐行 envelope 正确；
- `menu tree` 人类模式渲染与真库一致（快照测试）。

### M3：dict + config（可演示：字典+参数全流程）

范围：`dict type/data` 全命令、`config list/get/set/delete`、upsert、builtin 保护。
**DoD**：
- §4.4 完整字典创建示例与 §4.5 脚本取值示例实测通过；
- `DICT_TYPE_HAS_DATA` 阻塞与 `--force` 连删契约测试覆盖；
- 删除 builtin config 被 `--force` 前置拦截的测试通过。

### M4：Skill 与文档（可演示：Agent 按 SKILL.md 完成 SOP）

范围：SKILL.md + references 四件套、`--help` 全量文案、troubleshooting 按退出码成文。
**DoD**：
- 一个未接触本项目的 Agent 仅凭 SKILL.md 完成"新建菜单+按钮+字典"场景（人工验收脚本）；
- `--help` 输出与 cli-reference.md 快照一致；
- 本文档 §4/§5 示例全部标注"已实测回填"。

### v1.1（已废除，不开发）

**2026-08-24 用户决策：废除**。不开发 X-Api-Encrypt 加密拦截器与 captcha 两段式登录（详见 §8.4）；本工具要求后端**不开启** API 加密与登录验证码（README 已标明使用前提）。

### v1.2：租户体系（已交付，2026-08-24）

范围与行为以 `.scratch/v1.2-design-draft.md`（评审定稿）为准，本节记录里程碑与实测结论摘要：

- **M5（visit 基础设施 + tenant package）**：ApiClient `visitTenantId` 三纪律（仅带 Authorization 注入 / refresh 永不注入 / flag 0 显式关闭）、resolveConfig 双读链（`VITE_VISIT_TENANT_ID` 规范优先 + `VITE_VISTIT_TENANT_ID` 兼容）、`core/tenant/menu-set.ts` 集合运算（add 子树展开+祖先链补全 / remove 收紧 / diff / ref 解析）、`tenant package` 五命令（update 的 dry-run 与正式执行同构输出 `{diff, affectedTenants}`，幂等跳过，空集防误拦截）。
- **M6（tenant + role/user/permission 最小集）**：tenant 五命令（密码三形态、`--expire-time` 三形态、换套餐 `TENANT_PACKAGE_CHANGED` 级联提示、系统租户拦截、update 补丁=未传字段回填现值）；role list/get/create、user list/get/create、permission 四命令（assign-role-menu 复用 menu-set，submitted/effective 回读对比 + `MENU_FILTERED_BY_PACKAGE` 剔除显式化）。
- **M7（Skill/文档/发布）**：SKILL.md 租户 SOP + 总则 3 条（跨租户自检/级联 dry-run/submitted-effective 对比）+ 场景 7 行；references 四件套；CHANGELOG；v1.2.0 发布。
- **实测契约结论**（均已回填设计稿 §1.4 与 CHANGELOG）：套餐 page 含 menuIds；后端接受空 menuIds（空集拦截是产品决策）；租户 page 含 packageId；无乐观锁字段；get 不存在返回 code=0+data:null；租户 update 必填字段全量；**visit 拦截器本地可用**；**visit 常驻 env 会让所有请求落到 visit 租户视角**（simple-list 被套餐过滤 1458→257——SKILL 总则 7 的依据）。
- **决策记录**（详 `.scratch/v1.2/issues/03-g1-design-review.md`）：命令分组 `tenant package`；update 不带 menu flags 只改元信息；role/user 最小集含 role create + user list；env 双读兼容；一条龙为管道配方非编排命令；空集拦截保留；版本号直接 v1.2.0（v1.1 跳号）。

### v2 展望（不做承诺，仅方向）

- system 其余模块的**全量** CRUD（role/user 的 update/delete/update-password/update-status）、dept/post 模块、data-scope；
- MCP 端（`apps/mcp`，core 原样复用）；
- export-excel 导出与 `--output <file>` 二进制豁免规则；
- 菜单/字典/租户的声明式"期望状态同步"（desired-state sync：声明文件 → diff → apply）。

---

## 12. 附录

### 12.1 术语表（全工具一套说法）

| 术语 | 含义 |
|---|---|
| envelope | `--json` 模式的统一输出包裹结构 `{ok, command, data, warnings, error, meta}` |
| NDJSON | 一行一个 JSON 对象的批量格式，用于 `--from-file` 多条输入/输出 |
| profile | 一套后端环境配置（local/test），决定读哪个 env 文件与凭据文件 |
| 凭据文件 | 存 accessToken/refreshToken 的 0600 JSON 文件 |
| 掩码指纹 | token 前 6 后 4 的脱敏展示（如 `abcd12…wxyz`） |
| 父级智能解析 | `--parent` 接受 id/path/name/0 四种写法并按序判定的规则 |
| upsert | `config set` 的语义：存在则更新，不存在则新建 |
| 契约测试 | 直连本地 48080 真后端验证 API 行为的测试层 |
| 套餐 | 租户套餐（tenant package）：一组菜单的集合，租户绑定后其可见菜单由套餐决定 |
| 访问租户 | visit tenant：`--visit-tenant-id` 声明的目标租户；请求（含数据过滤）落到该租户，登录租户不变 |
| 半选父节点 | 树勾选里子节点部分选中时父节点的中间态；其 id 属于后端 menuIds 存储集合 |
| 祖先链补全/收紧 | add 菜单时自动补全祖先链（模拟半选随行）/ remove 子树后无剩余选中时祖先自动移除 |
| diff / affectedTenants | tenant package update 的增删菜单集合 / 受级联影响的绑定租户列表（结构化影响报告） |
| submitted / effective | permission assign 命令的"请求集合"与"实际生效集合"；差值=被套餐范围剔除的菜单 |

### 12.2 退出码速查

`0` 成功 ｜ `1` 内部 ｜ `2` 用法 ｜ `3` 配置 ｜ `4` 认证 ｜ `5` 上游/业务 ｜ `6` 转换 ｜ `7` 批量部分失败
