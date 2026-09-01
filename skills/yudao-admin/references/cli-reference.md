# cli-reference.md — yudao-cli 全命令 flags 总表

> 与 `yudao --help` / `yudao <cmd> --help` 实测输出同步。npm 包名：`@yudao-cli/cli`，安装：`npm install --global @yudao-cli/cli`，安装后 bin 入口为 `yudao`。
>
> 源码开发时使用 `node apps/cli/dist/main.js`；先执行 `pnpm install && pnpm build`。

## 全局 flags（加在任何子命令前）

| flag | 说明 | 默认 |
|---|---|---|
| `--json` | 结构化输出（envelope）；非 TTY 自动开启 | TTY false |
| `--profile <name>` | 环境 profile（决定读 `.env.<name>` 与凭据文件） | `local` |
| `--base-url <url>` | 覆盖后端地址（不含 /admin-api） | env 链 |
| `--api-url <path>` | 覆盖 API 前缀 | `/admin-api` |
| `--tenant-id <id>` | 覆盖租户 id | env 链 |
| `--visit-tenant-id <id>` | 跨租户访问头：请求以"访问租户"身份落到目标租户（需 `system:tenant:visit` 权限）。**0 = 显式不发送（覆盖 env）** | env 链，未配置不发送 |
| `--timeout <ms>` | HTTP 超时 | 15000 |
| `--verbose` | stderr 详细日志 | off |
| `--quiet` | stderr 仅错误 | off |
| `--no-color` | 禁色（尊重 NO_COLOR） | 自动 |
| `--version` | 版本 | — |

## auth

```
yudao auth login [-u <name>] [-p <pwd>] [--password-stdin] [--tenant <name|id>] [--show-token]
yudao auth logout
yudao auth status
yudao auth whoami
```

- login 凭据优先级：flag > `YUDAO_USERNAME`/`YUDAO_PASSWORD` > `.env.<profile>` 的 `VITE_APP_DEFAULT_LOGIN_USERNAME`/`VITE_APP_DEFAULT_LOGIN_PASSWORD` > TTY 交互；非 TTY 无密码直接 exit 4。
- `--show-token` 会暴露 accessToken 明文，仅人工调试用。

## menu

```
yudao menu list [--name <kw>] [--status <enable|disable>] [--type <dir|menu|button>] [--parent <id|path|name>]
yudao menu tree [--type <dir|menu|button>]
yudao menu get <id>
yudao menu create [字段flags] [--from-file <file|->] [--dry-run]
yudao menu update <id> [字段flags] [--from-file <file>] [--dry-run]
yudao menu delete <id> [--force] [--yes]
```

字段 flags（create/update 共用）：`--name` `--type <dir|menu|button>` `--parent <id|/path|name|0>` `--sort` `--path` `--icon` `--component` `--component-name` `--permission` `--status <enable|disable>` `--visible/--no-visible` `--keep-alive/--no-keep-alive` `--always-show/--no-always-show`

- `--parent` 解析顺序：`0`/缺省→根级；纯数字→id；`/`开头→path 精确；其余→name 精确。多命中→exit 2 `MENU_PARENT_AMBIGUOUS`；命中按钮→exit 2 `MENU_PARENT_IS_BUTTON`。
- **注意 path 匹配的是单个菜单自身的 path 字段值**（如 `/system`、`user`），不是全路径链（`/system/user` 不存在时用 `menu tree` 先找 id）。
- create 的 type 条件必填：dir→name+path；menu→name+path+component；button→name+permission。
- `--from-file`：单 JSON 对象=单条；NDJSON=批量（每行 envelope，部分失败 exit 7）。**批量记录里的 `parentId` 只能引用创建前已存在的菜单**（id 数字或 name 字符串）。
- delete 有子级→exit 5 `MENU_HAS_CHILDREN`；`--force --yes` 自底向上递归删。

## tenant package（v1.2）

```
yudao tenant package list [--name <kw>] [--status <enable|disable>] [--all] [--page-no N] [--page-size N]
yudao tenant package get <id|name>
yudao tenant package create --name <n> (--add-menu <ref>... | --menu-ids <id,id> | --from-file <file>) [--status <s>] [--remark <r>] [--dry-run]
yudao tenant package update <id|name> [--name] [--add-menu <ref>...] [--remove-menu <ref>...] [--menu-ids <ids>] [--status] [--remark] [--from-file <file>] [--dry-run]
yudao tenant package delete <id|name>
```

- **menuIds 变化会级联同步到所有绑定租户**（后端行为）——update 必须先 `--dry-run` 看 `diff`（增删菜单名单）与 `affectedTenants`（受影响租户名单）。
- `--add-menu <ref>`（可重复）树勾选语义：目录=展开整棵子树 + 补祖先链；`--remove-menu` 反向收缩（连带移除的祖先目录逐个 warning `MENU_ANCESTOR_PRUNED`）。ref 解析同 `--parent` 三规则（id|/path|name），但**按钮可命中**。
- `--menu-ids` 原样集合专家模式，与 `--add/--remove` 互斥。
- 增量结果为空 → exit 2 `TENANT_PACKAGE_MENUS_EMPTY`（防误操作；`--from-file` 提交空数组是显式意图，放行）。
- update 幂等：diff 为空不发 PUT，warning `TENANT_PACKAGE_NO_CHANGE`。
- delete 无 `--force`：被租户绑定是后端硬约束 → exit 5 `TENANT_PACKAGE_USED`（hint 列出租户名与迁移指引）。

## tenant（v1.2）

```
yudao tenant list [--name <kw>] [--status <s>] [--all] [--page-no N] [--page-size N]
yudao tenant get <id|name>
yudao tenant create --name <n> --package <id|name> --expire-time <t> --account-count <n> --username <u> (-p <pwd>|--password-stdin) [--contact] [--mobile] [--websites <a,b>] [--status <s>] [--dry-run]
yudao tenant update <id|name> [--name] [--package <id|name>] [--contact] [--mobile] [--expire-time <t>] [--account-count] [--websites] [--status] [--dry-run]
yudao tenant delete <id|name>
```

- `tenant create` 后端级联：建 `tenant_admin` 角色（菜单=套餐）+ 管理员用户（`--username`/密码）并绑定。
- `--expire-time` 三形态：`2027-12-31`（补当天尾）/ `2027-12-31T10:00:00` / `+30d` `+6m` `+1y`（相对偏移）/ 毫秒时间戳。
- `--package` 变化即换套餐：后端重置 tenant_admin 角色菜单、普通角色取交集（warning `TENANT_PACKAGE_CHANGED`）；dry-run 同样展示级联提示。
- 系统租户（packageId=0）update/delete → 前置拦截 exit 5 `TENANT_IS_SYSTEM`。
- username 4-30 位字母数字、密码 4-16 位（CLI 预校验）；密码缺失非 TTY → exit 2（与 auth login 的 exit 4 区分）。

## role / user / permission（v1.2 最小集）

```
yudao role list
yudao role get <id|name>
yudao role create --name <n> --code <c> [--sort N] [--status <s>] [--remark <r>] [--dry-run]
yudao user list [--username <kw>] [--page-no N] [--page-size N]
yudao user get <id|username>
yudao user create --username <u> --nickname <n> (-p <pwd>|--password-stdin) [--mobile] [--email] [--sex <1|2>] [--dept <id>] [--posts <id,id>] [--dry-run]
yudao permission list-role-menus <roleId>
yudao permission assign-role-menu <roleId> (--add-menu <ref>... | --remove-menu <ref>... | --menu-ids <ids>) [--dry-run]
yudao permission list-user-roles <userId>
yudao permission assign-user-role <userId> --roles <id|name,...> [--dry-run]
```

- `user create` **不收 roleIds**（后端设计如此）——角色分配独立走 `permission assign-user-role`。
- `assign-*` 全部全量替换语义（幂等）。`assign-role-menu` 与 tenant package update 共用 menu-set 集合运算；提交后回读输出 `submitted`/`effective` 并列——跨租户时超套餐菜单被后端剔除，warning `MENU_FILTERED_BY_PACKAGE`。
- `--roles` 每项接受 `id|name`（name 经 role simple-list 解析，多命中 → exit 2 `ROLE_NAME_AMBIGUOUS`）。
- 跨租户操作：所有命令加 `--visit-tenant-id <目标租户>`（数据落到目标租户，登录会话不变）。

## dict

```
yudao dict type list [--name <kw>] [--status <s>] [--all] [--page-no N] [--page-size N]
yudao dict type get <id|type>
yudao dict type create --name <n> --type <t> [--status <s>] [--remark <r>] [--dry-run]
yudao dict type update <id|type> [--name] [--status] [--remark]
yudao dict type delete <id|type> [--force]
yudao dict data list [--type <dictType>] [--label <kw>] [--status <s>] [--page-no N] [--page-size N]
yudao dict data get <id>
yudao dict data create --type <t> --label <l> --value <v> [--sort N] [--color <c>] [--css-class <c>] [--status <s>] [--remark <r>] [--dry-run]
yudao dict data update <id> [--label] [--value] [--sort] [--color] [--status] [--remark]
yudao dict data delete <id>
```

- type 命令的位置参数接受数字 id 或 type 字符串（如 `system_user_sex`）。
- `dict data list --type X` 走 page + dictType 过滤（后端 `/dict-data/type` 端点 404，已改道；pageSize>200 自动翻页）。
- `--color` 取值：default|primary|success|warning|danger|info。
- `dict type delete` 有数据→exit 5 `DICT_TYPE_HAS_DATA`；`--force` 连带删数据。

## config

```
yudao config list [--name <kw>] [--key <kw>] [--type <builtin|custom>] [--page-no N] [--page-size N]
yudao config get <key|id>
yudao config set <key> <value> [--name <n>] [--category <c>] [--visible|--no-visible] [--remark <r>]
yudao config delete <id|key> [--force]
```

- `config get <key>`：人类模式输出裸值（供 `$(...)` 嵌套）；`--json` 时 `data` 为 `{key, value}`。
- `config set` 是 upsert：精确匹配 key 存在则 update，否则 create（type=2 自定义）。
- `config delete`：系统内置（type=1）默认拒绝；`--force` 才删。

## 输出 envelope（--json）

```json
{ "ok": true|false, "command": "menu create", "data": …, "warnings": [...], "error": null | {code, severity, message, hint, retryable}, "meta": {version, profile, elapsedMs} }
```

失败 envelope 走 **stdout**（Agent 解析入口），stderr 同步一行人类摘要。退出码：0 成功｜1 内部｜2 用法｜3 配置｜4 认证｜5 上游/业务｜6 转换｜7 批量部分失败。
