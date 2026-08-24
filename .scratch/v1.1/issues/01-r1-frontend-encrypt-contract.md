# 前端加密契约全解（origin/ 源码研究）

Type: research
Status: resolved

## Question

通读 `origin/src`（芋道管理前端 vue3 源码），产出 **CLI 侧需逐条复刻的加密行为清单**：

1. `isEncrypt` 的默认值在哪里设置、默认开还是关？哪些请求默认加密、哪些显式豁免（已知 login 豁免——`origin/src/api/login/index.ts:15`）？refresh-token、logout、验证码端点呢？
2. 加密请求的最终线上形态：`config.data = ApiEncrypt.encryptRequest(...)`（`origin/src/config/axios/service.ts:86-98`）后，axios 实际发出的 body 是什么（raw Base64 字符串还是 JSON 字符串字面量）？Content-Type 是什么？`X-Api-Encrypt: true` 头的确切拼写？
3. GET 请求（无 body）如何处理？查询参数参与加密吗？
4. 响应解密判定（`service.ts:118-131`）：响应头精确匹配规则、解密后 JSON.parse 失败的行为。
5. AES 参数确认：ECB/PKCS7/密钥 32 字符 UTF-8/输出 Base64（`origin/src/utils/encrypt.ts`）——CLI 在 Node（无 CryptoJS）下用什么等价实现（node:crypto `aes-256-ecb`）？
6. `.env` 相关：`VITE_APP_API_ENCRYPT_*` 五个变量在 `origin/.env*` 文件里的实际配置值（密钥可标注脱敏指纹但长度/字符集要记录）。

产出写入本工单 `## Answer`：带 `文件:行` 引用的行为清单 + 一份"CLI 复刻对照表"（前端行为 → CLI 目标行为）。

## Answer

调查方法：通读 `origin/src/config/axios/{service,index,config}.ts`、`origin/src/utils/encrypt.ts`、`origin/src/api/login/index.ts`、`origin/.env*`，并用 `node:crypto` 对 AES-256-ECB 路径做了本地往返验证（origin/node_modules 未安装，CryptoJS 侧等价性基于其源码语义：WordArray 密钥无 salt，`CipherParams.toString()` 退化为密文纯 Base64）。

### 1. `isEncrypt` 默认值与豁免清单

- **没有全局默认 true**。`isEncrypt` 是**逐请求 opt-in** 标志：全仓库对它的写入仅有一处显式赋值 `isEncrypt: false`（login 豁免，`origin/src/api/login/index.ts:19-21`）；拦截器只读取它（`origin/src/config/axios/service.ts:86`）。`request()` 包装器（`origin/src/config/axios/index.ts:7-16`）和 axios 实例（`service.ts:39-47`）均不注入 `isEncrypt`。⇒ **当前前端代码实际没有任何请求会被加密**（无调用点传 `isEncrypt: true`），机制是预留的。
- 全局子系统开关另有 `VITE_APP_API_ENCRYPT_ENABLE === 'true'`（`origin/src/utils/encrypt.ts:10`，`.env:28` 为 true；关闭时 `encryptRequest` 原样返回 data，`encrypt.ts:157-159`）。加密生效需同时满足：enable 开 + 该请求 headers.isEncrypt truthy + 有 body。
- **refresh-token**：完全绕过 —— 用全局 `axios.post`（非 service 实例）直发 `POST {base}/system/auth/refresh-token?refreshToken=xxx`，不经过任何拦截器，无加密、无 Authorization，仅带 tenant-id（`service.ts:241-244`）。
- **logout**：`request.post({url:'/system/auth/logout'})` 无 data、未设 isEncrypt（`api/login/index.ts:41-43`）——即使开了加密，`config.data` 为空也不会加密（`service.ts:89`）。
- **验证码**：`system/captcha/get` / `system/captcha/check` 走 `postOriginal`，未设 isEncrypt（`api/login/index.ts:79-86`）→ 明文。
- 同文件其余 auth 端点（register/sendSmsCode/smsLogin/socialLogin/reset-password，`api/login/index.ts:26-91`）均未设 isEncrypt → 明文。
- 细节：`isEncrypt`/`isToken` 这类布尔标志本身会作为 HTTP 头随请求发出（axios 不剔除布尔值），无副作用，服务端忽略。

### 2. 加密请求的线上形态（`service.ts:86-98`）

- 触发条件：`headers.isEncrypt` truthy 且 `!headers.isEncrypted`（防 401 刷新回放时二次加密，`service.ts:170-172`），且 `config.data` 非空（`service.ts:89`）。
- 序列化：data 若已是 string 直接加密，否则 `JSON.stringify(data)`（`encrypt.ts:162`）。
- 加密后 `config.data = <Base64 字符串>`（`service.ts:90`；CryptoJS `AES.encrypt(...).toString()` 输出**裸 Base64 密文**，无 salt 前缀）。axios 对 string body 原样发送 ⇒ **HTTP body 是裸 Base64 字符串**（不是 JSON 字符串字面量、无引号、无包裹对象）。
- Content-Type：不改变，保持包装器设置的 `application/json`（`config/axios/index.ts:12` + `config/axios/config.ts:25`）——即"Base64 body + application/json 头"的组合。
- 加密标识头：`config.headers['X-Api-Encrypt'] = 'true'`（`service.ts:92`）——头名来自 `VITE_APP_API_ENCRYPT_HEADER`（`.env:29`，缺省回退 `'X-Api-Encrypt'`，`encrypt.ts:11`），值是**字符串 `'true'`**。
- 加密失败（如密钥未配置/长度错）：直接 throw，请求被拒绝（`service.ts:94-97`）。

### 3. GET 请求

- 加密块对全部方法生效，但 `if (config.data)` 守卫意味着 **GET（无 body）永不加密、也永不加 `X-Api-Encrypt` 头**（`service.ts:89-93`）。
- 查询参数完全不参与加密：经 `qs.stringify(params, { allowDots: true })` 明文序列化（`service.ts:44-46`）；不少 API 还直接把参数拼在 URL 字符串里（如 `api/login/index.ts:32,37`）。

### 4. 响应解密判定（`service.ts:118-131`）

- 判定：`response.headers['X-Api-Encrypt'] === 'true' || response.headers['x-api-encrypt'] === 'true'`（精确等于字符串 `'true'`，两种大小写各试一次，`service.ts:119-122`）**且** `typeof data === 'string'`（`service.ts:123`；blob/arraybuffer 响应是对象类型，天然跳过）。
- 解密：AES.decrypt(Base64→Utf8)（`encrypt.ts:53-79`）→ 尝试 `JSON.parse`；**parse 失败不报错，返回解密后的原字符串**继续走 code 判断（`encrypt.ts:220-225`；此时 `data.code ?? 200` 被当成功返回）。解密结果为空串会抛"可能是密钥错误或数据损坏"（`encrypt.ts:71-73`）。
- 解密过程抛错（密钥错/Base64 坏等）⇒ 整个响应 reject：`throw new Error('响应数据解密失败: ' + msg)`（`service.ts:127-130`）。
- 解密后的 JSON 需是标准 `{code, data, msg}` CommonResult 结构（后续 `service.ts:146` 起按 code 分支）。

### 5. AES 参数与 node:crypto 等价实现

- 参数（`encrypt.ts:26-45`）：`CryptoJS.AES.encrypt(data, CryptoJS.enc.Utf8.parse(key), { mode: ECB, padding: Pkcs7 })`；密钥强制 32 字符（UTF-8 即 32 字节 ⇒ **AES-256**-ECB，无 IV）；输出 `encrypted.toString()` = 密文标准 Base64（含 `=` 填充）。请求加密用 `REQUEST_KEY`，响应解密用 `RESPONSE_KEY`，**是两个不同的密钥**（`encrypt.ts:13-14`，`.env:31-32`）。
- node:crypto 等价（无第三方依赖，已本地验证往返一致）：

```ts
import { createCipheriv, createDecipheriv } from 'node:crypto'
// 加密（等价 encrypt.ts AES.encrypt；node 块密码默认即 PKCS#7 padding，无需额外处理）
const cipher = createCipheriv('aes-256-ecb', Buffer.from(key, 'utf8'), null) // key 必须 32 字节
const ciphertextB64 = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]).toString('base64')
// 解密（等价 AES.decrypt）
const decipher = createDecipheriv('aes-256-ecb', Buffer.from(key, 'utf8'), null)
const plaintext = Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString('utf8')
```

- 对应关系：CryptoJS `Pkcs7` ↔ node 默认 autopadding；CryptoJS Base64 输出 ↔ node `'base64'`（同一标准字母表）；ECB 无 IV ↔ `createCipheriv` 第三参传 `null`。解密时 `final()` 在 padding/密钥错误时抛异常，对应前端"解密失败 reject"。
- 依赖版本参考：crypto-js ^4.2.0、jsencrypt ^3.5.4（`origin/package.json:49,60`）；RSA 分支（`encrypt.ts:85-138`）在当前配置下未启用（ALGORITHM=AES）。

### 6. `.env` 实际配置（仅 `origin/.env` 定义，`.env.dev/.env.local/.env.prod/.env.stage/.env.test` 均未覆盖）

| 变量 | 值（`.env:28-32`） |
|---|---|
| `VITE_APP_API_ENCRYPT_ENABLE` | `true`（字符串比较 `=== 'true'` 生效） |
| `VITE_APP_API_ENCRYPT_HEADER` | `X-Api-Encrypt` |
| `VITE_APP_API_ENCRYPT_ALGORITHM` | `AES` |
| `VITE_APP_API_ENCRYPT_REQUEST_KEY` | 32 字符、纯数字 `[0-9]`，指纹 `5254…1395` |
| `VITE_APP_API_ENCRYPT_RESPONSE_KEY` | 32 字符、纯数字 `[0-9]`，指纹 `9610…8883`（与请求密钥不同） |

`.env:33-34` 另有一组被注释掉的 RSA 公私钥示例（PKCS#8 Base64）。

### CLI 复刻对照表

| 前端行为（引用） | CLI 目标行为 |
|---|---|
| 全局开关 `ENABLE === 'true'`（encrypt.ts:10,157；.env:28） | 配置项 `apiEncrypt.enable`；对齐本地后端 48080 未开加密，CLI 默认 false，可配置开启 |
| `isEncrypt` 逐请求 opt-in，无全局默认（service.ts:86；全仓唯一赋值 login:false） | CLI 逐请求/逐端点开关，默认明文；不做"全局默认加密" |
| login 显式豁免 `isEncrypt:false`（api/login/index.ts:19-21） | CLI `/system/auth/login` 走明文 JSON |
| refresh-token 用全局 axios 绕过拦截器、refreshToken 放 query（service.ts:241-244） | CLI `/system/auth/refresh-token?refreshToken=…` 永不加密、不带 Bearer |
| logout 无 body 天然不加密（api/login/index.ts:41-43；service.ts:89） | CLI logout 明文 POST 空 body |
| 验证码/短信/注册等 auth 端点未设 isEncrypt（api/login/index.ts:26-91） | CLI 这些端点明文 |
| 有 body 才加密：`JSON.stringify` → AES → body 为**裸 Base64 字符串**，Content-Type 仍 `application/json`，加头 `X-Api-Encrypt: true`（service.ts:89-93；index.ts:12；config.ts:25） | CLI：`createCipheriv('aes-256-ecb', reqKey, null)` + `toString('base64')` 作为原始 body 发送，头 `X-Api-Encrypt: true`，Content-Type 保持 application/json |
| 请求/响应使用**不同** 32 字节密钥（encrypt.ts:13-14；.env:31-32） | CLI 配置 `requestKey`（加密出站）与 `responseKey`（解密入站）两个独立 key |
| GET/无 body 永不加密、query 明文（service.ts:89,44-46） | CLI GET 及无 body 请求直接明文，不加加密头 |
| 响应判定：`X-Api-Encrypt`/`x-api-encrypt` 精确 `=== 'true'` 且 body 为 string（service.ts:119-123） | CLI 同判定；注意 Node http/undici 读响应头是小写键 `x-api-encrypt` |
| 解密失败 → 整响应 reject（service.ts:127-130）；解密成功但非 JSON → 按原字符串继续（encrypt.ts:220-225） | CLI：`final()` 抛异常时报错；`JSON.parse` 失败返回原字符串不视为错误 |
| 401 刷新回放用 `isEncrypted` 防二次加密（service.ts:170-172） | CLI 若实现 401 刷新重试，重放时跳过加密步骤 |
| 上传 multipart 不开加密（FormData 若被 JSON.stringify 会损坏，index.ts:42-46 + encrypt.ts:162） | CLI 文件上传走明文 multipart，不走加密路径 |
