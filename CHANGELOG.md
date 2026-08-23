# Changelog

本项目的所有显著变更记录于此。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [SemVer](https://semver.org/lang/zh-CN/)。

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
