# M6 实现：tenant + role/user/permission 最小集

Type: task
Status: open
Blocked by: 04

## Question

（执行票，直接施工）按设计稿 §4.3/§4.5-§4.7/§11-M6 实现：

- `yudao tenant` 五命令：create（密码三形态 + expire-time 三形态解析 `core/tenant/time.ts` + 后端级联管理员提示）、update（--package 换套餐级联提示 TENANT_PACKAGE_CHANGED、系统租户拦截 TENANT_IS_SYSTEM、无 username/password flag）、list/get/delete；
- `role list/get/create`、`user list/get/create`、`permission list-role-menus/assign-role-menu/list-user-roles/assign-user-role`（assign-role-menu 复用 menu-set + 提交后回读对比 submitted/effective，剔除 warning MENU_FILTERED_BY_PACKAGE）；
- 契约测试全链（设计稿 §10.2 步骤 1-7：套餐→租户→visit 建用户→分配角色→回读→超套餐剔除→错误路径），A9-A12/A14/A16 验证结论回填；
- **visit 机制可用性实测**（Not yet specified 关联）：M5/M6 契约测试带 visit 头的首批请求若 404/无效果，判定本地后端无 TenantVisitContextInterceptor，回到地图更新（降级方案或升级后端）。
- DoD 见设计稿 §11 M6：`tenant create --password-stdin` 全流程一条 bash 脚本零交互跑通。

## Resolution

（完成后填写：提交记录、A9-A12/A14/A16 结论、visit 实测结论）
