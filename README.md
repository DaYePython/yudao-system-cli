# yudao-system-cli

管理芋道(yudao)后台系统基础数据（菜单/字典/参数/**租户体系**）的双受众命令行工具——人类在终端直接用，AI Agent 通过 [skills/yudao-admin/SKILL.md](skills/yudao-admin/SKILL.md) 调度用。

架构设计见 [DESIGN.md](DESIGN.md)（唯一蓝本）；v1.2 租户体系设计定稿见 `.scratch/v1.2-design-draft.md`。

## 使用前提：后端不开启加密与验证码

本工具**不做** API 加密（X-Api-Encrypt）与登录验证码适配（原 v1.1 规划已于 2026-08-24 废除，标记为不开发功能）。请确保后端**不开启**这两项（yudao 默认即关闭）；若后端开启了加密或强制登录验证码，`yudao auth login` 将无法工作。

## 快速开始

### npm 用户

```bash
npm install --global @yudao-cli/cli
yudao --version
yudao --help
```

安装后直接使用 `yudao` 命令。CLI 运行时依赖 `@yudao-cli/core` 和 `@yudao-cli/shared`，会随 npm 自动安装。

### 源码开发

```bash
pnpm install
pnpm build          # 三个包：shared → core → apps/cli

# 直接跑
node apps/cli/dist/main.js --help

# 本地开发软链
pnpm --filter @yudao-cli/cli link --global
```

环境配置来自项目根 `.env.local`（兼容 VITE_ 变量名）：

```ini
VITE_BASE_URL='http://localhost:48080'
VITE_API_URL=/admin-api
VITE_TENANT_ID=1
VITE_APP_DEFAULT_LOGIN_USERNAME=admin
VITE_APP_DEFAULT_LOGIN_PASSWORD=admin123
# 可选（一般保持注释）：VITE_VISIT_TENANT_ID 会让所有请求默认落到该租户视角
```

## 常用命令

```bash
# 登录（token 存 ~/.config/yudao-cli/credentials-local.json，0600）
echo 'admin123' | yudao auth login -u admin --password-stdin

yudao auth status                 # 排障第一入口（含 visitTenantId 自检）
yudao menu tree                   # 菜单树
yudao menu create --type dir --name 报表中心 --path /report --icon ep:pie-chart
yudao menu create --type menu --name 销售报表 --parent 报表中心 \
  --path sales --component report/sales/index --permission report:sales:list
yudao dict type create --name 性别 --type my_sex
yudao dict data create --type my_sex --label 男 --value 1 --color primary
yudao config get some.key         # 输出裸值，可 $(...) 嵌套

# v1.2 租户体系
yudao tenant package update 基础套餐 --add-menu 报表中心 --dry-run   # 预演级联影响
yudao tenant package update 基础套餐 --add-menu 报表中心             # 级联所有绑定租户
yudao tenant create --name 新租户 --package 基础套餐 --expire-time +1y \
  --account-count 10 --username tenant1 --password-stdin            # 级联建管理员
yudao user create --username tester1 --nickname 测试员 --password-stdin --visit-tenant-id 2
yudao permission assign-user-role <userId> --roles tenant_admin --visit-tenant-id 2
```

所有命令支持 `--json`（统一 envelope `{ok, command, data, warnings, error, meta}`），非 TTY 自动开启。

## 测试

```bash
pnpm test            # 单测 + e2e smoke（无后端依赖）
pnpm test:contract   # 契约测试：CLI 对本地 48080 全链路实测（YUDAO_CONTRACT_TEST=1，见 DESIGN.md §10.2）
```

## 发布到 npm

GitHub Actions 只会在推送匹配 `vX.Y.Z` 的 tag 时发布，不会因普通 push 或 Pull Request 发布。首次启用前，在 npm 创建具有发布权限的 granular access token，并在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中保存为 `NPM_TOKEN`。

发布前将 `apps/cli`（包名 `@yudao-cli/cli`）、`packages/core`、`packages/shared` 的版本统一更新，并同步更新 `CHANGELOG.md`，然后推送对应 tag：

```bash
# 例如三个 package.json 都更新为目标版本后
git tag vX.Y.Z
git push origin vX.Y.Z
```

workflow 会依次发布 `@yudao-cli/shared`、`@yudao-cli/core` 和 `@yudao-cli/cli`，并在上传前执行构建、测试、bin smoke 和 npm tarball 内容校验。CLI 安装后可直接使用 `yudao` 命令。

## 结构

```
apps/cli          # commander 薄壳：参数解析、渲染、退出码
packages/core     # 纯逻辑：配置分层、凭据、401 刷新、API 客户端、菜单层级解析
packages/shared   # envelope 类型与 NDJSON 工具
skills/yudao-admin  # Agent 调度 Skill（SKILL.md + references/）
origin/           # yudao-ui-admin-vue3 前端副本（只读参考，不修改）
```
