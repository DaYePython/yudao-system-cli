# 加密配置与 auto 探测决策

Type: grilling
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）
Blocked by: 01, 02

## Question

基于 01（前端契约）与 02（后端行为）的研究结论，与人敲定 CLI 侧加密的**配置面与探测语义**：

1. 密钥来源：静态配置（`YUDAO_ENCRYPT_KEY` 环境变量 / `.env.<profile>`，与前端 `VITE_APP_API_ENCRYPT_REQUEST_KEY/RESPONSE_KEY` 对应——请求/响应是否各一把）？还是 get-key 动态拉取（若后端支持）？key 如何脱敏展示（沿用掩码指纹惯例）。
2. `YUDAO_ENCRYPT=auto|on|off` 的精确语义：auto 的探测算法（02 给出的建议）、探测结果缓存策略（每命令探测一次？进程内缓存？）、on 但后端不支持时的报错行为。
3. 加密范围：全请求还是白名单（login/refresh 是否豁免——与前端一致）？GET 无 body 请求带不带 `X-Api-Encrypt` 头？
4. 错误模型：解密失败/密钥缺失/密钥长度非法的新错误码命名与退出码归属（现 CONFIG_MISSING? 新 ENCRYPT_*?），`--json` envelope 如何标注"本响应已解密"。
5. v1.1 是否明确只做 AES（RSA 出局确认——Out of scope 已预判，请人确认）。

解决后：若推翻 Out of scope 预判（如需 RSA），更新 map.md。
