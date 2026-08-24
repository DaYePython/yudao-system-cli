# 滑块验证码契约全解（origin/ 源码 + 本地后端联调研究）

Type: research
Status: resolved

## Question

通读 `origin/src/components/Verifition/`（AJ-Captcha 滑块组件）与 `origin/src/views/Login/components/LoginForm.vue`、`origin/src/api/login/index.ts`，产出 **CLI 两段式登录所需的完整契约**：

1. `POST system/captcha/get`：请求字段（`captchaType` 取值：`blockPuzzle`/`clickWord`?）、响应结构（`repCode/repData`：`originalImageBase64`、`jigsawImageBase64`、`token`、`secretKey`、`suffixStr`?）。
2. `POST system/captcha/check`：请求体怎么构造——滑动距离 `pointJson` 的坐标原点/比例怎么算（VerifySlide.vue 里滑块 x 坐标 → 后端期望的 point 格式）、`secretKey` 的 AES 加密细节（`Verifition/src/utils/ase.ts`：密钥怎么来——后端 get 返回的动态 `secretKey`? 算法/模式/padding/编码）、`token` 字段怎么带。
3. check 通过后登录怎么用：`captchaVerification` 的构造（AES 加密 `{captchaType, pointJson, token}`?）、放进 login body 的字段名；check 不通过时前端行为（刷新重试）。
4. 登录是否需要验证码如何判定：`captcha-enable` 端点存在吗（本地探测 401，见 map Notes）？LoginForm.vue 怎么决定显示滑块？后端配置项是什么（`yudao.captcha.enable`?）？
5. 本地后端实测（带 `tenant-id: 1`，免登录）：完成一次 `get → (以某 x 距离) check`，记录 check 的失败响应形态（repCode/repMsg），确认 point 坐标系（失败消息会提示偏差吗）。
6. 结论必须回答：**CLI 让人完成滑块后拿到什么凭据**（`captchaVerification` 一次性字符串? token+point 可复用?），以及"两段式"中第二段（带凭据重登）的确切字段。

产出写入本工单 `## Answer`：端点契约表 + captchaVerification 构造伪代码 + 本地实测记录（带 `文件:行` 引用）。

## Answer

### 1. 端点契约表

所有请求带 `tenant-id: 1` 头（`Content-Type: application/json`），均免登录。AJ-Captcha 响应是 `postOriginal`（绕过 yudao CommonResult 包装的原始 `repCode/repData` 信封，见 `origin/src/api/login/index.ts:79-86`）。

| 端点 | 方法 | 请求体 | 响应（有效字段） | 备注 |
|---|---|---|---|---|
| `/system/captcha/get` | POST | `{"captchaType":"blockPuzzle"}` | `repCode:"0000"` + `repData.secretKey`（16 字符 UTF-8 动态密钥）、`repData.token`（UUID）、`repData.originalImageBase64`（背景图 PNG）、`repData.jigsawImageBase64`（滑块块图 PNG） | `captchaType` 还可取 `clickWord`（点选）/`pictureWord`，见 `Verify.vue:120-135`；登录只用 `blockPuzzle`（`LoginForm.vue:167`）。**无 `suffixStr`**；repData 其余字段（`point/pointJson/captchaVerification/wordList/...`）全为 null（VO 序列化噪声，实测确认），前端也只消费上述 4 个字段（`VerifySlide.vue:363-366`） |
| `/system/captcha/check` | POST | `{"captchaType":"blockPuzzle","pointJson":"<AES 密文>","token":"<get 的 token>"}` | 成功 `{"repCode":"0000","repData":null,"success":true}`；坐标错 `6111 "验证失败"`；token 已消费/失效 `6110 "验证码已失效，请重新获取"` | `pointJson` = AES 加密的 `{"x":<滑块位移>,"y":5}`，见下节。check 失败前端 1 秒后 `refresh()` 重新 get（`VerifySlide.vue:318-321`），**失败后原 token 立即作废，不可重试同一 token**（实测，下节 #3） |
| `/system/auth/login` | POST | `{"username","password","captchaVerification"}`（+可选 `socialType/socialCode/socialState`，`origin/src/api/login/types.ts:1-8`） | CommonResult（`code:0` + TokenType）；验证码错时后端抛登录失败错误 | `captchaVerification` 在提交前注入（`LoginForm.vue:248-250`）。login 请求显式 `isEncrypt:false` 豁免 API 加密（`origin/src/api/login/index.ts:15-23`） |
| `/system/auth/captcha-enable` | GET | — | HTTP 200 + 业务体 `{"code":401,"msg":"账号未登录"}` | 端点存在但**本地后端未放行匿名访问**（实测）；且 origin 前端源码无任何调用（rg 全仓无匹配）。CLI 不可依赖它做启用判定 |

启用判定（子问题 4）：前端完全由静态 env 开关 `VITE_APP_CAPTCHA_ENABLE` 决定（`LoginForm.vue:178` 读入，`:78` 控制 `<Verify>` 渲染，`:197-206` 分支：`'false'` 直接 `handleLogin({})`——即不带 captchaVerification 登录）。`.env:14` 与 `.env.dev:37` 为 `true`，`.env.local:34` 本地开发为 `false`。后端侧对应 `yudao.captcha.enable` 配置（只控制 login 时是否强制校验，不影响 captcha/get 可用性）；本地后端实测该强制校验未开启（实测 #4）。

### 2. captchaVerification 构造伪代码（Node 视角，无 CryptoJS）

AES 细节（以 `origin/src/components/Verifition/src/utils/ase.ts:6-14` 为准）：**AES-128-ECB、PKCS7 padding、无 IV、密钥 = get 返回的 `secretKey` 原文按 UTF-8 取字节（16 字节）、输出 Base64**。前端明文 JSON 是 `JSON.stringify({x, y:5.0})` → 即 `{"x":100,"y":5}`（JS 数字 5.0 序列化为 5；实测后端接受）。

```js
// node:crypto 等价实现（与 ase.ts 的 CryptoJS 结果逐字节一致，实测已验证后端可解密）
const crypto = require('node:crypto')
function aesEncrypt(word, secretKey) {              // secretKey = get.repData.secretKey，16 字符
  const c = crypto.createCipheriv('aes-128-ecb', Buffer.from(secretKey, 'utf8'), null)
  return Buffer.concat([c.update(Buffer.from(word, 'utf8')), c.final()]).toString('base64')
}

// ── 第一段：滑块验证 ──
const g = await POST('/system/captcha/get', { captchaType: 'blockPuzzle' })
const { secretKey, token, originalImageBase64, jigsawImageBase64 } = g.repData

// x 坐标系：滑块从最左端拖到目标的位移（px），按显示宽度归一化回 310px 基准
// （后端原图固定 310x155；VerifySlide.vue:275-276: moveLeftDistance * 310 / imgWidth）
// y 固定 5.0（blockPuzzle 后端只比对 x，y 为常量；VerifySlide.vue:280）
const x = Math.round(dragDistancePx * 310 / displayWidth)   // dragDistancePx 原点=滑块初始(最左)位置
const pointJson = aesEncrypt(JSON.stringify({ x, y: 5.0 }), secretKey)
const chk = await POST('/system/captcha/check', { captchaType: 'blockPuzzle', pointJson, token })
if (chk.repCode !== '0000') { /* 6111/6110 → 重新 get，换新 token/secretKey/图 */ }

// ── 一次性登录凭据：token---point 串整体再 AES ──（VerifySlide.vue:301-306）
const captchaVerification = aesEncrypt(token + '---' + JSON.stringify({ x, y: 5.0 }), secretKey)

// ── 第二段：带凭据登录 ──
await POST('/system/auth/login', {
  username, password, captchaVerification,
  // socialType/socialCode/socialState 可选（社交登录时）
}, { headers: { 'tenant-id': tenantId } })
```

注意：`captchaVerification` **不是**加密 `{captchaType, pointJson, token}` 对象，而是加密 `token + "---" + pointJson明文` 字符串（`VerifySlide.vue:301-306`）；`pointJson` 在 check 里单独出现，在 captchaVerification 里以明文子串出现，两处 AES 密钥相同（同一 secretKey）。

### 3. 本地实测记录（http://localhost:48080/admin-api，tenant-id:1，2026-08-24）

1. `POST /system/captcha/get` → HTTP 200 `repCode:"0000"`；`token:"4b2a67b1d7e94369a4eda444f4a7e727"`、`secretKey:"epFZktClo4fhZTzC"`（16 字符）、originalImageBase64 34096 字符、jigsawImageBase64 1644 字符；`point/pointJson/captchaVerification/result` 等扩展字段实测为 null/false（`suffixStr` 缺席）。
2. `POST /system/captcha/check`（node:crypto AES-128-ECB 加密 `{"x":100,"y":5}` 为 pointJson）→ HTTP 200 `{"repCode":"6111","repMsg":"验证失败","repData":null,"success":false}`。**同时证明 node:crypto 实现与 CryptoJS 等价**（后端成功解密并进入坐标比对，若密文非法会报解析错误而非 6111）。失败消息不提示偏差方向/距离。
3. 同 token 立即再 check → `{"repCode":"6110","repMsg":"验证码已失效，请重新获取"}` → **一次 check（无论成败）即消费 token，失败重试必须重新 get**。
4. `POST /system/auth/login`（`captchaVerification:"FAKE-NOT-AES-BASE64=="` + 错密码，仅 2 次探测）→ `{"code":400,"msg":"请求参数不正确:密码长度为 4-16 位"}`（第一次密码 21 位被参数校验拦下）；换 12 位密码 → `{"code":1002000000,"msg":"登录失败，账号密码不正确"}`。即**本地后端 login 当前未强制校验验证码**（假串直接放行到密码比对；标准 yudao 实现 captcha 校验先于密码校验，故可断定 `yudao.captcha.enable=false`，生产开启时的典型报错为"登录失败，验证码校验失败"——CLI 应以错误文案/配置开关兼容两种部署）。
5. `GET /system/auth/captcha-enable` → HTTP 200 业务体 `{"code":401,"msg":"账号未登录"}`（端点在但匿名不可用）。

### 4. 结论：CLI 两段式第二段的确切入参

- 人完成滑块后 CLI 持有的凭据是**一次性字符串 `captchaVerification`**（AES(token+"---"+pointJson, secretKey) 的 Base64）；token 本身不可复用——check 一次消费（一次校验），login 再消费（AJ-Captcha 二次校验后即删），成功登录一次即作废，且 check 成功到 login 有缓存时效，应尽快提交。
- 第二段 = `POST /admin-api/system/auth/login`，headers `tenant-id: <id>`（+ `Authorization` 无需），body：`{"username","password","captchaVerification"}`（社交场景另加 `socialType/socialCode/socialState`）。无 captcha 部署下 `captchaVerification` 可省略或为空串（前端 `handleLogin({})` 行为，`LoginForm.vue:197-206,249`）。
- CLI 启用判定不可用 `/system/auth/captcha-enable`（需登录，鸡生蛋）：建议 CLI 配置开关（对齐前端 `VITE_APP_CAPTCHA_ENABLE`）+ login 报验证码错误时降级触发两段式。
