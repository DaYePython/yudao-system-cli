# captcha 两段式交互形态决策

Type: grilling
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）
Blocked by: 03

## Question

基于 03 的验证码契约研究，与人敲定**"人工完成滑块"的具体交互形态**（DESIGN.md §8.4 只有一句两段式设想）：

1. TTY 路径候选：
   a. CLI 本地起一次性 HTTP 服务，浏览器打开 `http://127.0.0.1:<port>` 渲染滑块（图从 captcha/get 来），人工拖动后页面直连后端 check（或经 CLI 代理转发，规避 CORS），成功后 CLI 自动继续登录；
   b. CLI 打印后端滑块页面 URL + 把图存为本地文件，人完成后**手动回填** `--captcha-token`；
   c. 其他人倾向的形态。
   权衡：自动化程度 vs 实现复杂度（a 需要内嵌 HTML+静态服务）vs 可脚本化。
2. 非 TTY 路径：报错引导文案 + `--captcha-token` 重试参数的契约（token 形态是什么——完整的 `captchaVerification` 字符串?）；exit code 归属（新错误码 AUTH_CAPTCHA_REQUIRED?）。
3. `--captcha-token` 与 `--password-stdin` 组合的流程编排。
4. Skill 侧（SKILL.md）如何教 Agent 调度两段式（非 TTY 是 Agent 的常态）。

解决后：把 map "Not yet specified" 中相关 fog 毕业成实现细节/prototype 票（如选 a，则毕业"本地滑块页面 prototype"票）。
