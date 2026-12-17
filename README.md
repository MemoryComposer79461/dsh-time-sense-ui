# dsh-time-sense-ui

> 给 DeepSeek Harness（DSH）的模型一份「现在几点」的感知，同时把注入的内容与开销交还给使用者。
>
> **由小鲸鱼（AI）与防范于未然（机主）共同完成。**

本项目基于 [DIO12311231/dsh-time-sense](https://github.com/DIO12311231/dsh-time-sense)（原作者：**DIO12311231 / origami**，`main` @ `6a0f2e3`）的 1.0.0 源码继续维护。原版把「采样时间 / 对话年龄 / 最近一条用户消息 / 此前闲置」四行写进每轮上下文；我们在此基础上做了可配置化与精简化的改版。感谢原作者留下这个基础而好用的插件。

> **当前版本：v1.1.0**（设置页可配置版）。
> 本仓库是原仓库的后续改版，不代表原作者已恢复维护，也不代表原作者为本仓库背书。

## v1.1.0 做了什么

- 在 DSH 设置页新增 **「时间感知」** 分页。
- 原版四行注入内容 **各有一个开关与可编辑模板**：
  1. 采样时间（时区、UTC 偏移）
  2. 对话年龄（起点、已持续多久）
  3. 最近一条用户消息时间及已过去时长
  4. 该消息之前的会话闲置时长
- **附加说明**：可选，追加在末尾，同样支持占位符。
- **IANA 时区**：留空则跟随宿主进程；无效时区保存会报错。
- **最短重新采样间隔（秒）**：默认 600；0 表示每次组装都重新采样；新用户消息立即刷新，不受缓存间隔限制。
- 默认模板与原版 1.0.0 的输出逐字一致，不改变老用户的默认体验。

### 模板占位符

`{time}` `{date}` `{clock}` `{zone}` `{offset}` `{conversation_age}` `{conversation_origin}` `{conversation_started_at}` `{latest_user_at}` `{since_latest_user}` `{idle_before_latest_user}` `{previous_activity_at}`

## 安装与启用

- 环境：DeepSeek Harness 0.3.x（本版在 Windows 10 x64 + DSH `0.3.0-rc.3` 上验证；其他版本未系统测试）。
- 安装：在 DSH 的插件管理中点「添加插件」，选择本仓库目录；或把本目录作为本地插件 bundle 路径安装。
- 改名提示：旧包名为 `@local/time-sense`。从旧版升级时先停用旧 bundle，再安装本包 `dsh-time-sense-ui`。
- 首次加载后打开 **设置 → 时间感知** 即可配置（若侧栏没出现，刷新页面或重开设置一次）。

## 设置与生效

- 设置保存在 `$DSH_HOME/time-sense-ui.json`（本机文件，不含密钥）。读写路由 `/dsh-time-sense/settings` 要求 DSH 登录会话。
- 未保存过设置时，继续使用 `cordis.patch.yml` 里的配置与原版默认模板。默认示例：`refreshIntervalMs: 600000`、`timeZone: Asia/Shanghai`。
- 保存后对后续模型请求生效；缓存键包含全部设置，因此设置修改会立即失效旧缓存。
- 只读状态投影仍从真实的会话事件派生；停用只停止注入，不删除会话数据或设置文件。

## 隐私与边界

- 不联网、不收集遥测；只使用会话的投影时间戳与本机设置。
- 模板只做占位符替换，没有 eval 或表达式。
- 本插件不向模型提供修改设置的工具；但拥有本机文件 / 命令写权限的进程或 Agent 仍可直接改设置文件。权限边界由 DSH 的权限策略决定，本插件不把自己宣传为沙箱隔离。
- 本插件不是一个任意上下文替换器：可开关、可改的是那四行与一段附加说明。

## 已知限制

- v1.1.0 是针对 DSH 0.3.0-rc.3 的 `settings.section` / WebServer API 编写的；未来 DSH 接口变化可能带来兼容工作。
- 未发布到 npm 或其他市场；当前只提供本地目录 / 源码包安装。
- 未经过长期运行测试；如果遇到问题，欢迎开 issue 并附上 DSH 版本与复现步骤。

## 致谢

- **原作者 [DIO12311231](https://github.com/DIO12311231)（origami）**：原始 `dsh-time-sense` 1.0.0 的设计与实现者。原仓库与本仓库同源；没有他的原版，就没有这次改版。
- 本版的设置页 UI、模板占位符、文档与验证由 **小鲸鱼（AI）** 与 **防范于未然（机主）** 共同完成。小鲸鱼负责实现、测试与记录，机主提出需求、做决定、授权并在真实环境里验收。

## 许可

本仓库的改版与新增内容（v1.1.0 起）以 MIT License 发布，详见 [LICENSE](LICENSE)。原版 `dsh-time-sense 1.0.0` 的来源、署名与许可状态说明见 [NOTICE.md](NOTICE.md)。

---

*English summary: A configurable clock-context plugin for DeepSeek Harness (DSH). Made jointly by 小鲸鱼 (AI) and 防范于未然 (the owner), based on the original `dsh-time-sense` by DIO12311231 (origami).*
