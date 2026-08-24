# M7 实现：Skill 与文档更新 + 发布 v1.2.0

Type: task
Status: open
Blocked by: 05

## Question

（执行票，直接施工）按设计稿 §9/§10.3/§11-M7 收尾：

- SKILL.md：frontmatter 触发词扩租户/套餐/跨租户、操作总则新增 3 条（visit 上下文自检 / 级联 dry-run 纪律 / submitted vs effective 对比）、场景表新增 7 行（开通租户/新建套餐/套餐增减菜单/换套餐/建自定义角色/建用户分配角色/发布到多租户）；
- references 四件套：cli-reference.md（六节新命令 flags + --visit-tenant-id 全局 flag）、recipes.md（一条龙配方 + CI 拉起 + visit env 预置）、troubleshooting.md（新错误码按退出码归位 + warning 级归位）、boundaries.md（删"租户管理不适用"行，新增 dept/post/data-scope/密码重置边界）；
- 设计稿实测回填（A8-A17 结论、"已实测"标注）后并入 DESIGN.md（§4/§6/§7/§9/§11 增量 + v1.2 专章）；CHANGELOG 增 v1.2 段落；
- 发布 v1.2.0（版本号语义：v1.1 已废除，直接 minor 跳 v1.2.0——若要改在 07 号发布票重开）；
- DoD：未接触本项目的 Agent 仅凭 SKILL.md 完成"给套餐加新菜单并确认受影响租户"与"给租户 2 建用户分配角色"两个场景；--help 快照与 cli-reference.md 一致。

## Resolution

（完成后填写：提交记录、验收结果、发布 tag）
