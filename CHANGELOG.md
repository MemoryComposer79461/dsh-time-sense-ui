# 更新记录

## 1.3.3 — 适配 DSH 0.4.0-rc.1（2026-12-28）

- **兼容范围**：`engines.dsh` 由 `^0.3.0-rc.4` 放宽为 `^0.3.0-rc.4 || ^0.4.0-rc.1`，同时支持 DSH 0.3.x 与 0.4.x（0.4.0-rc.1 为本轮实机验证基线；0.3.x 沿用 1.3.2 的既有验收记录）。
- **0.4.0 核对结果**：所用 `sessionProjections.register`、`systemPrompt.context`、`agent/pre-step`（`{ prepend: true }`）、`ctx.inject(['webServer'])` + `webServer.register`、客户端 `settings.section` 槽位在 0.4.0-rc.1 中均存在且签名兼容，Host/Client 代码无需改动。
- **实机验证（Windows + DSH 0.4.0-rc.1）**：插件行 `fiberPhase=active`；运行时上下文快照中出现 `time-sense` 段（`现在 2026-12-28 18:28（Asia/Shanghai，UTC+08:00）。`）；会话投影缓存已写入 `timeSense`（stateVersion 4）状态；`settings.section` 槽位出现 `id=time-sense`（active）；匿名 `GET /dsh-time-sense/settings` 返回 401（路由已注册且要求登录）。
- **测试**：`test-security` 版本断言更新为 1.3.3；全套 90 项回归通过（Node v26.15.1）。

## 1.3.2 — 设置路由等待 webServer 就绪（2026-12-23）

- **修复：DSH 重启后设置页可能 HTTP 404（`GET /dsh-time-sense/settings`）**。旧实现在 `apply` 时用 `ctx.get('webServer')` 只探测一次：如果 DSH 这次的加载顺序让本插件先于 `webServer` 服务就绪，路由就被静默跳过且不再重试（时间注入仍正常，只是设置页打不开；重载插件可临时恢复）。现在改用 `ctx.inject(['webServer'], …)`，等服务可用后再注册设置路由；没有 `webServer` 的 headless 宿主依然照常加载，不阻塞时钟上下文。
- 新增 `scripts/test-route.mjs`（5 项回归）：webServer 迟到时等待并由 `ctx.inject` 注册、无 webServer 时时钟上下文照常加载、延迟注册的路由可响应 `GET /dsh-time-sense/settings`、路由定义正确（exact / auth required）。
- **测试**：`test-clock` 24 + `test-robustness` 32 + `test-cadence` 14 + `test-security` 9 + `test-preferences` 6 + `test-route` 5 = **90 项全部通过**（Node v24.21.0）。
- **实测**：DSH 0.3.0-rc.5 / Windows：重启后旧 1.3.1 曾 404，重载恢复；装 1.3.2 后设置路由正常注册（匿名 GET → 401，登录态下设置页可用）。

## 1.3.1 — 用户时钟与闲置边界修复（2026-12-22）

- **修复：压缩续接后的首条真实消息不再漏掉「此前已闲置」**。会话压缩检查点、运行时上下文等合成 `user/message` 不再推进 `lastActivityAt`；活动时间只由真实用户消息、Agent 回复与工具结果推进。此前隔夜约 9h30m 的闲置会被 09:01:29.385 的 `compact-checkpoint` 重置为约 1.4 秒，导致阈值判断失败。
- **修复：机主经微信桥接发来的消息重新计入用户时钟**。`lib/clock.js` 新增 `isGenuineUserSource`：除原生 `source.kind === 'user'`，也接受 `source.kind === 'wechat' && source.fromMaster === true`。仅此范围内的消息进入 `firstUserAt` / `lastUserAt` 并参与首步 pending-user 捕获；其他微信说话人（`fromMaster: false` 或缺失）、`schedule`、合成上下文仍不计入，避免把家人/群聊/系统注入误当成机主。
- **投影 `stateVersion` 3 → 4**：折叠语义改变，旧缓存自动丢弃并按新规则重放；设置文件格式仍为 `version: 3`，不迁移、不清空用户偏好。
- **测试**：`test-cadence` 增加 3 项回归（共 14 项）：仅机主/原生用户来源计入、压缩检查点不吞掉实测的隔夜 9h29m 闲置、首步快照识别机主微信消息。全套 85 项通过（24 + 32 + 14 + 9 + 6）。

## 1.3.0 — 按轮次调度、偏好保护与发布整理（2026-12-21）

- **五种注入内容可按轮次调度**：自定义模式的 `header`、`conversationAge`、`latestUser`、`idleBefore`、`customNote` 均可独立设置 `cadence`（每 N 轮注入一次，N 为 1–1000 的整数，1 为每轮）。
  - 轮次采用 DSH `turn/start` 的 turn 编号；公式 `(turn - 1) % N === 0`：N=1 每轮，N=2 第 1、3、5…轮，N=3 第 1、4、7…轮。
  - 预设里的四项时间内容保持每轮；手动改轮次会切到自定义，切换预设会把四项时间内容及其轮次重置为 1；附加声明及其轮次独立于预设、会保留。旧设置缺少 `cadence` 时按全 1 处理。
  - 锚点保护：任一相对时间条目命中且首行开启时自动补首行；闲置条命中且最近用户消息开启时自动补该条。显式关闭的条目不补。
- **首份快照修复**：监听 `agent/pre-step`，捕获本轮已领取、但尚未提交 `user/message` 的真实用户消息时间，临时补入投影，使第一个模型请求里的“最近用户消息”“此前闲置”就是当前消息；提交后恢复真实投影状态。用户消息时间戳使用 pre-step 领取时刻（与提交时刻通常只差毫秒）。
- **缓存修复**：缓存键加入 `turnNumber`，并拒绝时钟回拨后的旧缓存；纯轮次变化（无新用户消息）也会重新计算调度。
- **设置页与主题**：新增五项轮次输入与预览；说明轮次编号、锚点保护、条件不满足不补发和覆盖式快照语义；保留输入中的中间文本，失焦/回车才校验 1–1000 整数；未保存更改标记、重新载入确认与失败提示、相对时间锚点冲突提示、设置降级提示；改用当前 DSH 主题 token（`--dsw-alias-label-primary`、`--dsw-alias-button-primary-fill`、`--dsw-alias-label-primary-foreground`、`--dsw-alias-state-success-primary`、`--dsw-alias-state-error-primary` 等）。
- **更新与偏好保护**：设置与插件文件分离；新增 `time-sense-ui.json.bak` 上一好版本备份（保存可解析旧文件前生成，主文件损坏时自动读取，主文件损坏不会冲掉好备份）；加载时字段级容错，非法字段单独回退、合法偏好保留；设置 `version > 3` 时进入只读保护、拒绝 POST 覆盖（409）；「重新载入」GET 真正重新读取磁盘，能反映外部恢复、备份回退与更新版本状态。**附加声明 `customNote` 及其 `cadence.customNote` 独立于预设**：切换/更新预设、迁移和字段级恢复都不会清空有效附加声明；预设只管理四项时间内容及其轮次。
- **发布整理**：`engines.dsh` 声明 `^0.3.0-rc.4`；默认配置移除 `Asia/Shanghai`，未保存设置时跟随宿主时区；新增原创沙漏 `icon.svg` 并导出 `./icon`；设置版本升至 3，投影 `stateVersion` 升至 3。
- **独立重写与许可**：`index.js`、`lib/clock.js` 独立重写，不再复制原版源码；`full` 仅保留原版输出文案与行为兼容。旧 v1.1.0/v1.2.0 的许可范围与清理建议见 [NOTICE.md](NOTICE.md)。
- **测试**：功能/迁移 24 项、健壮性 32 项、轮次与首步修复 11 项、安全 9 项、更新与偏好保护 6 项（合计 82 项）全部通过；新增 `scripts/test-cadence.mjs`、`scripts/test-security.mjs`、`scripts/test-preferences.mjs`。Node.js 24/26 纯 Node 假 Cordis 环境，无新增依赖。
- 本版由小鲸鱼（AI）与防范于未然（机主）共同完成；原作者 DIO12311231（origami）的署名与原版说明见 [NOTICE.md](NOTICE.md)。

## 1.2.0 — 精简注入默认（2026-12-19 公开发布）

- **新装 / 未改动的旧默认使用「极简」预设**：平时只注入一行分钟精度的当前时间，例如 `现在 2026-12-17 21:16（Asia/Shanghai，UTC+08:00）。`；对话年龄、最近用户消息时间及已过时长不再默认输出。
- **条件式闲置提示**：极简默认仅在“最近一条用户消息之前”的闲置达到 30 分钟时追加一行 `此前已闲置 …。`；标准预设默认阈值 15 分钟并输出对话年龄；完整（原版）预设保留 1.0.0 四行英文、秒级精度、总是提示。
- **新增预设与设置项**：`minimal` / `standard` / `full` / `custom` 预设按钮，时间精度 `minute` / `second`，闲置阈值 `idleThresholdMinutes`（0–525600，0 表示总是提示）。手动改内容、模板、精度或阈值会自动切到「自定义」。`GET /dsh-time-sense/settings` 返回 `presets` 与版本。
- **时间精度**：分钟精度同时作用于时间戳与时长（不足一分钟显示 `<1m`）；同一分钟内的重复采样文本一致，减少无谓的上下文变化；新用户消息仍立即重新采样。
- **兼容 1.1.0 设置**：旧文件没有 `preset`。四行内容/模板仍是 1.1.0 未改默认时，视为未定制：内容升级为极简默认，同时保留启用状态、时区与刷新间隔；若改过任一内容、模板或开关，则迁为 `custom` 并保留旧文本与秒级语义。新设置文件写 `version: 2`。
- **坏输入加固**：设置加载只接受 JSON 对象根与对象 `settings`；数组、null、标量、截断 JSON、非法类型均安全回退到极简默认并记一次警告；version 2 缺失或写错 preset 不再误按旧版整份保留处理（未知 preset 拒绝、缺失回默认）；未知字段与原型污染形状不清洗宿主原型；模板只按字面替换，不求值。
- **测试**：功能/迁移 24 项、健壮性 27 项离线检查全部通过（Node.js 24；`node scripts/test-clock.mjs`、`node scripts/test-robustness.mjs`）。
- 本版由小鲸鱼（AI）与防范于未然（机主）共同完成；原作者 DIO12311231（origami）的署名与原版许可说明见 [NOTICE.md](NOTICE.md)。

## 1.1.0 — 设置页可配置版（2026-12-17 公开发布）

- 保留原版 1.0.0 时钟投影与默认四行输出作为默认值。
- 新增设置页「时间感知」：总开关；首行采样时间／对话年龄／最近用户消息／此前闲置四行独立开关与可编辑模板；可选附加说明；IANA 时区；最短重新采样间隔（秒）。
- 新增模板占位符：`{time}`、`{date}`、`{clock}`、`{zone}`、`{offset}`、`{conversation_age}`、`{conversation_origin}`、`{conversation_started_at}`、`{latest_user_at}`、`{since_latest_user}`、`{idle_before_latest_user}`、`{previous_activity_at}`。
- 设置保存在 DSH 主目录 `time-sense-ui.json`，经 DSH 登录会话保护的 `/dsh-time-sense/settings` 路由读写；保存后内存设置立即更新，新缓存键使下一次请求重新渲染，无需重启 DSH。
- 包名 `dsh-time-sense-ui`（旧名 `@local/time-sense`）；基于 [DIO12311231/dsh-time-sense](https://github.com/DIO12311231/dsh-time-sense) 1.0.0 源码继续维护。
- v1.1.0 由小鲸鱼（AI）与防范于未然（机主）共同完成；原作者 DIO12311231（origami）见 [NOTICE.md](NOTICE.md)。
