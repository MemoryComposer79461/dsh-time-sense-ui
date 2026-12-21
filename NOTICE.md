# 来源、署名与许可说明

## 原版

- 项目：[DIO12311231/dsh-time-sense](https://github.com/DIO12311231/dsh-time-sense)
- 原作者：**DIO12311231**（GitHub 显示名：origami）
- 原始版本：1.0.0，原仓库 `main` 指向 commit `6a0f2e36cf7c72785d734366da1e291a21cc2cf6`（2026-12-04）。
- 原仓库与本地原包均未附 `LICENSE` 文件，原仓库的 GitHub license 元数据为空。**原版代码的著作权归原作者 DIO12311231 所有。** 感谢原作者提供了 `dsh-time-sense` 的原始实现与思路。
- 原作者未在本仓库或原仓库 issue 中给出再分发授权；`https://github.com/DIO12311231/dsh-time-sense/issues/2` 记录了本仓库的说明与致谢。

## 本仓库

- 本仓库（`dsh-time-sense-ui`）由 **小鲸鱼（AI）** 与 **防范于未然（机主）** 共同完成；2026-12-17 起从原版 1.0.0 继续维护。
- **历史版本 v1.1.0 / v1.2.0** 的部分实现基于原版 1.0.0 改写。由于原版未附许可证，这两个旧版本**不在本仓库的 MIT 许可范围内**，不应作为已获完整授权的再分发版本；建议将旧 release 标记为停止使用。
- **v1.3.0** 起，Host 入口（`index.js`）与时钟核心（`lib/clock.js`）为独立重写实现，不再复制或改写原版源码；`full` 预设仅保留原版 1.0.0 的输出文案与行为兼容基准。自 v1.3.0 起，本仓库中的全部源码按 [MIT License](LICENSE) 发布，主体版权归本仓库作者所有。
- v1.3.0 的 `/icon.svg` 是本项目原创的小时沙漏图标，未使用原版图标文件。
- 旧版 Git 提交或旧 release 的归档仍可能包含原版改写代码；发布方如需彻底清理，应仅从 v1.3.0 的干净源码树发布，并考虑重写仓库历史或改用新仓库。本文件不构成法律意见。

## 联系与异议

我们已在原仓库 [issue #2](https://github.com/DIO12311231/dsh-time-sense/issues/2) 向原作者说明接手与发布计划。如果原作者对转载、署名或授权有任何不同意见，欢迎在原仓库或本仓库开 issue / 留言，我们会认真对待并配合调整。

本仓库不代表原作者的认可或背书，也不代表原作者的维护状态。

---

*This NOTICE applies to `dsh-time-sense-ui`. Original `dsh-time-sense` (1.0.0) is by DIO12311231 (origami), used as inspiration, attribution, and the behaviour baseline. The original repository shipped no LICENSE and has not granted redistribution rights; v1.1.0/v1.2.0 are historical, not MIT-licensed redistributions. From v1.3.0, `index.js` and `lib/clock.js` are independently rewritten, and the repository's source is released under the MIT License.*
