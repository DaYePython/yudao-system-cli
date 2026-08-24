# 租户体系 API 契约全解（套餐/租户/角色/用户/permission + visit-tenant-id）

Type: research
Status: closed
Resolved: 2026-08-24（Explore 子代理调研，origin/ 前端源码 + ruoyi-vue-pro master 后端源码交叉验证）

## Question

v1.2 租户体系扩展所需的全部上游契约：tenant-package / tenant / role / user / permission 端点与字段、update 的级联语义（menuIds↔packageId 关系）、visit-tenant-id 请求头机制、菜单与套餐的关系。

## Resolution

### 租户套餐（前缀 /system/tenant-package，权限 system:tenant-package:query|create|update|delete）

| 端点 | 方法 | 关键请求字段 | 响应 |
|---|---|---|---|
| /page | GET | pageNo/pageSize + name/status/createTime | PageResult<TenantPackageRespVO> |
| /get?id= | GET | id | 详情（含 menuIds） |
| /create | POST | name(必填) status(必填 0\|1) remark **menuIds(必填 number[]，后端 Set\<Long\>)** | Long |
| /update | PUT | 同 create + id | Boolean |
| /delete?id= | DELETE | id | Boolean |
| /simple-list（映射 /get-simple-list） | GET | 无（**免权限**，仅 ENABLE） | 精简列表 |

- 前端提交 menuIds = checkedKeys + halfCheckedKeys（**含半选父节点**，TenantPackageForm.vue L136-140）；空集合后端必拒（required 校验）。
- 删除约束：被租户绑定（getTenantCountByPackageId>0）→ 后端 TENANT_PACKAGE_USED 拒绝，无 force 通道。

### 租户（前缀 /system/tenant，权限 system:tenant:query|create|update|delete|visit）

| 端点 | 方法 | 关键字段 | 响应 |
|---|---|---|---|
| /page | GET | name/contactName/contactMobile/status/createTime（**无 packageId 过滤**） | PageResult（VO 含 packageId） |
| /get?id= | GET | id | 详情 |
| /create | POST | name/contactName(必填)/contactMobile/status/**packageId(必填)**/**expireTime(必填，毫秒时间戳)**/**accountCount(必填)**/**username+password(仅创建必填)**/websites | Long |
| /update | PUT | 同上 + id；**username/password 被忽略**（VO 无 menuIds 字段） | Boolean |
| /delete?id= | DELETE | id | Boolean |
| /simple-list | GET | **免权限 + PermitAll + @TenantIgnore** | 仅 id+name（ENABLE） |
| /get-id-by-name?name= | GET | PermitAll | Long（v1 auth login 已用） |

- create 后端级联（TenantServiceImpl，在 TenantUtils.execute(tenantId) 内）：建 tenant_admin 角色(code=tenant_admin) + assignRoleMenu(套餐 menuIds) → createUser(username/password) → assignUserRole → 回写 contactUserId。
- **update 级联**：packageId 变化时 updateTenantRoleMenu(新套餐 menuIds)——tenant_admin 角色重置为新套餐全集，其他角色取交集（只删不增）；packageId 不变则不动角色。
- 系统租户 packageId=0 不可 update/delete（TENANT_CAN_NOT_UPDATE_SYSTEM）。

### 套餐 update 级联（TenantPackageServiceImpl.updateTenantPackage）

menuIds 变化（CollUtil.isEqualList 比较）→ 遍历 getTenantListByPackageId 全部绑定租户 → 逐个 updateTenantRoleMenu（同一套角色重置/交集逻辑）。**改套餐菜单立即扩散到所有绑定租户。**

### role / user / permission（最小集）

- role：/system/role/{page,get,create,update,delete,delete-list} + /simple-list（免权限，按租户隔离）；SaveReqVO: name/code/sort/status/remark（**无 menuIds**，菜单绑定走 permission）。权限 system:role:*。
- user：/system/user/{page,get,list?ids=,create,update,delete,...} + /simple-list（免权限）；create: username(^[a-zA-Z0-9]{4,30}$)/nickname/password(4-16位，仅创建)/deptId(可选)/postIds(可选)/email/mobile/sex；**不收 roleIds**。权限 system:user:*。
- permission（前缀 /system/permission）：
  - GET list-role-menus?roleId= / POST assign-role-menu {roleId, menuIds}（权限 system:permission:assign-role-menu）
  - GET list-user-roles?userId= / POST assign-user-role {userId, roleIds}（权限 system:permission:assign-user-role）
  - assign-role-data-scope {roleId, dataScope, dataScopeDeptIds}
  - **assign-role-menu 有 handleTenantMenu 过滤：跨 visit 租户时超出套餐范围的 menuIds 被静默剔除。**

### visit-tenant-id 机制（跨租户核心）

- header 名精确 `visit-tenant-id`；前端 axios 拦截器对所有请求生效，前置条件：已带 Authorization 且 UI 运行时设置了 visitTenantId（localStorage，TenantVisit 下拉，需 system:tenant:visit 权限才渲染）。**前端无 VITE_VISIT_TENANT_ID env**（本仓库 .env.example 的 VITE_VISTIT_TENANT_ID=2 是用户手加笔误拼写）。
- 后端 TenantVisitContextInterceptor（yudao-spring-boot-starter-biz-tenant）：visit≠tenant 时校验 system:tenant:visit（否则 403"您无权切换租户"）→ TenantContextHolder.setTenantId(visit)——**整个请求含 DB 行级过滤落到目标租户**，请求结束恢复。
- 排除路径：/admin-api/system/user/profile/**、/admin-api/system/auth/**（refresh-token 不受 visit 影响）。
- **跨租户时权限校验被短路**：SecurityFrameworkUtils.skipPermissionCheck（LoginUser.visitTenantId != tenantId）→ @PreAuthorize 全部放行。
- 未验证：该机制引入的具体后端版本号（旧 2.0.x 可能无此拦截器）。

### 菜单与套餐

- 菜单表全局共享无 tenant_id；menu create 不受租户隔离（以系统租户身份操作）。
- 套餐表单菜单树复用 GET /system/menu/simple-list（免权限）；系统租户返回全量，非系统租户经 handleTenantMenu 过滤为套餐内菜单。
- 无 /system/tenant-package/get-tenant-package-list 专用端点。

### 出处

前端：origin/src/api/system/{tenantPackage,tenant,role,user,permission}/index.ts、src/views/system/{tenant,TenantPackage}Form.vue、src/config/axios/service.ts（L60-69 注入）、src/layout/components/TenantVisit/。后端：ruoyi-vue-pro master yudao-module-system（TenantController/TenantPackageController/RoleController/UserController/PermissionController/TenantServiceImpl/TenantPackageServiceImpl）+ yudao-framework（WebFrameworkUtils.HEADER_VISIT_TENANT_ID、TenantVisitContextInterceptor）。

**消费方式**：全部结论已注入 .scratch/v1.2-design-draft.md（§1.2 机制表 + §1.3 端点清单），设计以此为准，勿重复调研。
