# Changelog

本项目的所有显著变更记录于此。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [1.2.2] - 2026-09-01

### Changed

- npm CLI 包名改为 `@yudao-cli/cli`，继续提供 `yudao` bin；发布 workflow 与 workspace 过滤器同步更新。


### Fixed

- 统一 npm workspace 包版本，并启用 GitHub Actions tag 发布流程。
- CLI 运行时版本从 package manifest 读取，确保 `--version` 与发布包版本一致。


> v1.1（API 加密 + 验证码适配）已废除、未发布，版本号直接跳至 1.2.0。

### Added

- **`--visit-tenant-id` 全局 flag（跨租户通道）**：请求以"访问租户"身份落到目标租户（登录会话不变），需登录用户持 `system:tenant:visit` 权限；`0` 显式关闭。优先级链 flag > `YUDAO_VISIT_TENANT_ID` > `.env` 的 `VITE_VISIT_TENANT_ID`（规范拼写，优先）> `VITE_VISTIT_TENANT_ID`（既有拼写兼容）。仅对带 Authorization 的请求注入（对齐前端）；refresh-token 永不携带。`auth status` 新增 `visitTenantId`/`visitTenantSource` 自检字段。
- **`tenant package` 命令组**：`list` / `get` / `create` / `update` / `delete`。update 是核心——menuIds 变化会**级联同步到所有绑定租户**：`--dry-run` 与正式执行同构输出 `{diff: {added, removed}, affectedTenants, body}`；`--add-menu 目录` 树勾选语义（展开整棵子树 + 补祖先链，模拟前端 checkedKeys+halfCheckedKeys）；`--remove-menu` 子树收缩 + 祖先链收紧（连带移除的祖先逐个 warning）；`--menu-ids` 原样集合专家模式（互斥）；幂等（无变更跳过提交 `TENANT_PACKAGE_NO_CHANGE`）；空集防误操作拦截（`--from-file` 空数组显式放行）；delete 无 `--force`（被绑定是后端硬约束，hint 给迁移指引）。
- **`tenant` 命令组**：`list`（packageName 映射）/ `get`（id|name 双形态）/ `create`（密码三形态 flag/stdin/TTY + 用户名密码 CLI 预校验 + `--expire-time` 三形态 ISO 日期/相对偏移 `+30d`/毫秒时间戳 + 后端级联建管理员与 tenant_admin 角色提示）/ `update`（**`--package` 变化即换套餐**：warning `TENANT_PACKAGE_CHANGED` 说明角色重置级联；补丁语义未传字段回填现值）/ `delete`（系统租户 packageId=0 前置拦截）。
- **`role` / `user` / `permission` 最小集**：`role list/get/create`、`user list/get/create`（create 不收 roleIds——角色分配独立一步）、`permission list-role-menus/assign-role-menu/list-user-roles/assign-user-role`。assign-role-menu 与 tenant package update 共用同一套 menu-set 集合运算；提交后回读输出 `submitted`/`effective` 并列，超套餐菜单被后端剔除时 warning `MENU_FILTERED_BY_PACKAGE` 显式化。
- **错误码 15 条新增**：TENANT_PACKAGE_NOT_FOUND/AMBIGUOUS/USED/MENUS_EMPTY、TENANT_NOT_FOUND/IS_SYSTEM、MENU_REF_NOT_FOUND/AMBIGUOUS、ROLE_NOT_FOUND/NAME_AMBIGUOUS、USER_NOT_FOUND/USERNAME_INVALID/PASSWORD_INVALID、TENANT_EXPIRE_TIME_INVALID、VISIT_TENANT_INVALID；warning 级 7 条（TENANT_PACKAGE_CHANGED/NO_CHANGE、MENU_FILTERED_BY_PACKAGE、MENU_ANCESTOR_PRUNED、UPSTREAM_WRITE_MISMATCH 等）。
- **Skill 全面更新**：SKILL.md（租户体系 SOP + 操作总则新增跨租户自检/级联 dry-run/submitted-effective 对比三条纪律 + 场景表新增 7 行）；references 四件套（六节新命令 flags 总表、一条龙发布配方、租户环境一键拉起、visit 陷阱排查条目、边界表重划）。
- **测试**：core 单测新增 36（visit 注入矩阵含 refresh 反向断言、menu-set 集合运算 16 用例、expire-time 三形态与预校验）；契约测试新增 28（tenant package 15 + tenant/role/user/permission 跨租户全链 13，含 visit 建用户→分配角色→回读）。

### 后端契约差异（实测）

- 套餐 `page` 行**含 menuIds**（原假设列表轻量不含——list 直接展示菜单数列）。
- 后端**接受**空 menuIds 的 create/update（空套餐合法存在；CLI 空集拦截是防误操作产品决策）。
- 租户 `page` VO 含 packageId；套餐/租户 update 无乐观锁字段（read-modify-write 串行假设 + 回读验证）。
- 套餐/租户 `get` 不存在返回 code=0 + data:null（非业务错误码）——CLI 统一空判。
- 租户 update 后端要求 SaveReqVO 必填字段全量（CLI 补丁语义=未传字段回填现值）。
- visit-tenant-id 拦截器本地后端可用；**visit 常驻 env 会让所有请求落到 visit 租户视角**（menu simple-list 被套餐过滤 1458→257 实测）——SKILL 总则 7 强制写前报告实际作用租户。

## [1.0.0] - 2026-08-23

### Added

- **auth 命令组**：`login` / `logout` / `status` / `whoami`——access+refresh 双令牌、0600 凭据文件（XDG 目录、原子写、掩码指纹展示）、401 单次刷新重放、≤120s 临近过期预刷新；登录凭据回退链 flag > `YUDAO_*` env > `.env.<profile>` 的 `VITE_APP_DEFAULT_LOGIN_*` > TTY 交互。
- **menu 命令组**：`list` / `tree` / `get` / `create` / `update` / `delete`——`--parent` 智能解析（`id|/path|name|0`，歧义/按钮父级即失败）、type 条件必填校验（dir/menu/button）、path 根级前导斜杠自动纠正、`--dry-run` 预演、`--force --yes` 自底向上递归删、`--from-file` NDJSON 批量（逐行 envelope，部分失败 exit 7）。
- **dict 命令组**：`type` / `data` 双实体 CRUD——位置参数接受 id 或 type 字符串标识、`list --type` 走 page+dictType 过滤（专端点 404 已改道，>200 自动翻页）、删除前置数据检查 + `--force` 级联删。
- **config 命令组**：`list` / `get` / `set` / `delete`——set 为 upsert 语义、`get <key>` 人类模式输出裸值（供 `$(...)` 嵌套）、系统内置参数（type=1）删除保护。
- **输出契约**：统一 envelope `{ok, command, data, warnings, error, meta}`；失败 envelope 走 stdout（Agent 解析入口）；非 TTY 自动 `--json`；7 段退出码（0 成功 / 1 内部 / 2 用法 / 3 配置 / 4 认证 / 5 上游业务 / 6 转换 / 7 批量部分失败）。
- **配置分层**：flag > `YUDAO_*` 进程环境变量 > `.env.<profile>`（兼容 `VITE_*` 变量名）> 默认值；多 profile（local/test）凭据隔离。
- **Skill**：`skills/yudao-admin`——SKILL.md（操作总则 + 场景→命令序列 + 菜单层级 SOP）+ references 四件套（cli-reference / troubleshooting / recipes / boundaries）。
- **测试**：core 单测 38 用例（含 mock fetch 的 401 刷新重放会话矩阵）、e2e smoke 13 用例（真实 bin、无后端依赖、退出码与 envelope 契约）、契约测试 22 用例（真实 bin × 本地 48080 全链路，`YUDAO_CONTRACT_TEST=1` 门控 + 后端探测自动跳过 + 数据前缀隔离清理）；core 覆盖率 statements 96.7%。
- **工程化**：eslint（flat config）+ prettier、GitHub Actions CI（lint + test × node 20/22 + 手动契约 job）、CHANGELOG。

### Fixed

- `auth login` 的 `.env` 文件凭据回退在 ESM 下失效（`require()` 改静态 import）。
- `auth status` 未登录时按 DESIGN M1 DoD 返回 exit 4（原 exit 0）。
- dict type 查找不到时误用 `MENU_PARENT_NOT_FOUND`，改用专属错误码 `DICT_TYPE_NOT_FOUND`。

### 后端契约差异（实测）

- `/system/dict-data/type` 端点 404 → 改走 page + dictType 过滤。
- 菜单名全库唯一（"已经存在该名字的菜单"）；`menu get` 不存在 id 返回 code=0+data:null。
- `infra/config/page` 的 key 参数为模糊匹配，upsert 需精确命中判定。
