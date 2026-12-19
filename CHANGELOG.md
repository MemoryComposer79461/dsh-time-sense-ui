# 更新记录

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
