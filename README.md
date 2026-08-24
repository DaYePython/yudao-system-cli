# yudao-system-cli

管理芋道(yudao)后台系统基础数据（菜单/字典/参数）的双受众命令行工具——人类在终端直接用，AI Agent 通过 [skills/yudao-admin/SKILL.md](skills/yudao-admin/SKILL.md) 调度用。

架构设计见 [DESIGN.md](DESIGN.md)（唯一蓝本）。

## 使用前提：后端不开启加密与验证码

本工具**不做** API 加密（X-Api-Encrypt）与登录验证码适配（原 v1.1 规划已于 2026-08-24 废除，标记为不开发功能）。请确保后端**不开启**这两项（yudao 默认即关闭）；若后端开启了加密或强制登录验证码，`yudao auth login` 将无法工作。

## 快速开始

```bash
pnpm install
pnpm build          # 三个包：shared → core → apps/cli

# 直接跑
node apps/cli/dist/main.js --help

# 建议软链
npm link            # 之后可直接 `yudao ...`
```

环境配置来自项目根 `.env.local`（兼容 VITE_ 变量名）：

```ini
VITE_BASE_URL='http://localhost:48080'
VITE_API_URL=/admin-api
VITE_TENANT_ID=1
VITE_APP_DEFAULT_LOGIN_USERNAME=admin
VITE_APP_DEFAULT_LOGIN_PASSWORD=admin123
```

## 常用命令

```bash
# 登录（token 存 ~/.config/yudao-cli/credentials-local.json，0600）
echo 'admin123' | yudao auth login -u admin --password-stdin

yudao auth status                 # 排障第一入口
yudao menu tree                   # 菜单树
yudao menu create --type dir --name 报表中心 --path /report --icon ep:pie-chart
yudao menu create --type menu --name 销售报表 --parent 报表中心 \
  --path sales --component report/sales/index --permission report:sales:list
yudao dict type create --name 性别 --type my_sex
yudao dict data create --type my_sex --label 男 --value 1 --color primary
yudao config get some.key         # 输出裸值，可 $(...) 嵌套
```

所有命令支持 `--json`（统一 envelope `{ok, command, data, warnings, error, meta}`），非 TTY 自动开启。

## 测试

```bash
pnpm test            # packages/core 单测（28 用例）
# 契约测试：CLI 对本地 48080 全链路实测（见 DESIGN.md §10.2）
```

## 结构

```
apps/cli          # commander 薄壳：参数解析、渲染、退出码
packages/core     # 纯逻辑：配置分层、凭据、401 刷新、API 客户端、菜单层级解析
packages/shared   # envelope 类型与 NDJSON 工具
skills/yudao-admin  # Agent 调度 Skill（SKILL.md + references/）
origin/           # yudao-ui-admin-vue3 前端副本（只读参考，不修改）
```
