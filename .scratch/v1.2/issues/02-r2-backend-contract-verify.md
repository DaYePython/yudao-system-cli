# 01 号研究票假设的后端契约验证（A8/A13/A15/A17）

Type: research
Status: closed
Blocked by: 01
Resolved: 2026-08-24（直连本地 48080 实测，脚本 `.scratch/v1.2/verify-a8-a17.mjs`，admin 超管凭据；写数据 cli-verify-* 前缀已全部清理）

## Question

设计稿 §1.4 的四条 M5 期假设，直连本地 48080 验证，结论回填设计稿 §1.4。

## Resolution

### A8：套餐 page 响应含 menuIds —— 与假设相反 ✘

**假设**：page 不含 menuIds（列表轻量），仅 get 含。
**实测**：**page 行与 get 详情都含 menuIds**（row keys: `id,name,status,remark,menuIds,createTime`）。
**设计影响**：`tenant package list` 可以直接展示菜单数列（甚至菜单数变化无需 get 二次请求）；"受影响租户"统计不受影响。设计稿 §4.2 list 的"page 响应不含 menuIds（A8）"表述需修正。

### A13：空 menuIds 后端接受 —— 与假设相反 ✘（重要）

**假设**：create/update 提交空 menuIds 数组被后端拒绝。
**实测**：**后端照单全收**。`create {name, status, menuIds: []}` 返回 code=0 建出 id=114 的空菜单套餐（库里 menuIds=[]）；`update` 置空同样 code=0。
**旁证**：环境里已有一个人工建的套餐"测试套餐（啥都没有）"（id=113, menuIds 长度 3）——空菜单套餐在本后端是合法存在。
**设计影响**：设计稿 §4.2"集合运算结果为空 → exit 2（后端必拒）"的前置拦截理由不成立。前置拦截是否保留变成**产品决策**而非后端约束 mimic：仍可保留 exit 2 防误操作（清空套餐菜单大概率是失误），但 hint 措辞要从"后端必拒"改为"疑似误操作，确要清空请用 --from-file 显式提交空数组"；或者干脆放行交给后端。**归入 03 号评审票新增决策点**。

### A15：租户 page VO 含 packageId —— 符合假设 ✔

**实测**：page row keys: `id,contactName,contactMobile,status,websites,packageId,expireTime,accountCount,createTime`。
**设计影响**：§4.3 list 表格 PACKAGE 列与"受影响租户"统计（tenant page 全量翻页侧过滤 packageId）实现路径成立，无需逐租户 get。

### A17：无乐观锁/版本字段 —— 符合假设 ✔

**实测**：套餐 get keys 无 version/updateTime 等版本信号（仅 createTime）；原值回传 update 直接成功（code=0）。
**设计影响**：§5.4 并发说明（read-modify-write 无冲突信号，串行使用假设 + 回读验证）按原文成立。

### 附带发现

- 本地后端确实在线且租户体系端点可用（page/get/create/update/delete/simple-list 全部实测通过，simple-list 免权限）；
- 凭据文件 accessToken 首次请求 401（过期），用 CLI 跑了一次 `yudao dict type list` 触发自动刷新后恢复——v1 会话层行为正常，也提醒契约测试前置需先做一次任意已登录请求。

### 回填动作

设计稿 §1.4 表格 A8/A13/A15/A17 四行已在本次更新（结论列标注"已验证 2026-08-24"）；A13 的设计冲突已写入 §4.2 相应位置与 03 号评审票决策点 10。
