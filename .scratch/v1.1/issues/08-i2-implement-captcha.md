# 实现 captcha 两段式登录

Type: task
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）
Blocked by: 05, 06

## Question

按 05 的决策与 03 的契约实现（本 effort 执行纳入地图）：

1. `apps/cli/src/commands/auth.ts` 与 core 增加 captchaProvider（DESIGN.md §8.4 的"预留"落为实码）：探测登录是否需要验证码 → 按 05 选定形态完成"人工滑块"段 → 构造 `captchaVerification` → 登录。
2. `--captcha-token` 参数（非 TTY 两段式第二段）与 `--password-stdin` 组合编排；新错误码（AUTH_CAPTCHA_REQUIRED 类）与 exit code。
3. 若 05 选了本地页面方案，实现内嵌 HTML + 一次性本地服务（或按毕业出的 prototype 票成果）。
4. 单测：captchaVerification 构造（AES 细节按 03）、需要验证码时的报错路径；契约测试（依赖 06 的后端环境）覆盖 get→check→login 全链。
5. 同步 SKILL.md 两段式调度教学与 references/cli-reference.md、DESIGN.md §8.4。
