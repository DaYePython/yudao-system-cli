# boundaries.md — 何时不用本 CLI

| 场景 | 为什么不适用 | 替代 |
|---|---|---|
| 后端开启 API 加密（X-Api-Encrypt） | 本工具永久不开发加密适配（原 v1.1 规划已废除） | 关闭后端加密开关后使用本 CLI |
| 后端开启登录验证码 | 本工具永久不开发验证码适配（原 v1.1 规划已废除） | 关闭后端验证码开关后使用本 CLI |
| 部门/岗位管理 | v1.2 范围外（user create 的 --dept/--posts 只收 id，不管理实体） | Web 管理界面 |
| 数据权限（data-scope）分配 | v1.2 未接 assign-role-data-scope | Web 管理界面 |
| 用户改密/改状态/删除 | v1.2 user 只有 list/get/create | Web 管理界面 |
| 角色改名/删除 | v1.2 role 只有 list/get/create | Web 管理界面 |
| Excel 导出（export-excel 端点） | v1 未接 | Web 管理界面 |
| 文件上传、富文本、敏感字段编辑 | 超出结构化 CRUD 形态 | Web 管理界面 |
| 修改 origin/ 前端源码 | 本 CLI 只做后端数据管理 | 常规编码流程 |
| 套餐/租户批量 NDJSON 创建 | `--from-file` 仅单 JSON 对象（批量建租户/套餐低频） | 逐条创建或 Web 管理界面 |

v1.2 已支持（旧版边界表中的"用户/角色/租户管理不适用"行已移除）：菜单/字典/参数全量 + 租户套餐、租户开通与管理（含级联建管理员）、角色/用户最小集（list/get/create）、角色菜单与用户角色分配、`--visit-tenant-id` 跨租户操作（原"菜单挂到其他租户"行随之升级——跨租户数据操作统一走 visit 头而非 `--tenant-id` 覆盖）。
