# 更新记录

## 1.1.0 — 设置页可配置版（2026-12-17 公开发布）

- 保留原版 1.0.0 时钟投影与默认四行输出作为默认值。
- 新增设置页「时间感知」：总开关；首行采样时间／对话年龄／最近用户消息／此前闲置四行独立开关与可编辑模板；可选附加说明；IANA 时区；最短重新采样间隔（秒）。
- 新增模板占位符：`{time}`、`{date}`、`{clock}`、`{zone}`、`{offset}`、`{conversation_age}`、`{conversation_origin}`、`{conversation_started_at}`、`{latest_user_at}`、`{since_latest_user}`、`{idle_before_latest_user}`、`{previous_activity_at}`。
- 设置保存在 DSH 主目录 `time-sense-ui.json`，经 DSH 登录会话保护的 `/dsh-time-sense/settings` 路由读写；保存后内存设置立即更新，新缓存键使下一次请求重新渲染，无需重启 DSH。
- 包名 `dsh-time-sense-ui`（旧名 `@local/time-sense`）；基于 [DIO12311231/dsh-time-sense](https://github.com/DIO12311231/dsh-time-sense) 1.0.0 源码继续维护。
- v1.1.0 由小鲸鱼（AI）与防范于未然（机主）共同完成；原作者 DIO12311231（origami）见 [NOTICE.md](NOTICE.md)。
