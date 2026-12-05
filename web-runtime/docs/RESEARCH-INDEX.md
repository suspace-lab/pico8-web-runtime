# PICO-8 Web Runtime research index

本文是仓库研究成果的维护入口。`FINDINGS.md` 保留按实验时间展开的完整日志；这里按问题域
收敛已经证实的结论、证据和当前边界，避免后续工作重复分析已经解决的问题。

## 结论状态

| 问题域 | 当前结论 | 主要证据 |
| --- | --- | --- |
| 官方 Web 导出结构 | cart 数据与公共 runtime 可分离 | `artifacts/inventory/`、`artifacts/diffs/` |
| cart payload | 固定 32 KiB；资源 `0x0000..0x42ff`，代码从 `0x4300` 开始 | `artifacts/payloads/`、`scripts/extract_cart_payload.py` |
| Lua 表示 | 短代码 raw，其他代码可用 PXA；不是 C++/Lua 字节码恢复 | `artifacts/code/`、`scripts/decompress_cart_code.py` |
| PXA 解压 | header、长度、MTF literal、raw block、back-reference 已验证 | `tests/test_decompress_cart_code.py` |
| PXA 压缩 | v0.2.7 已逐字节复刻 | `scripts/official_pxa.py`、`artifacts/pxa-comparison.md` |
| raw/PXA 选择 | 内容相关；`pxa_size <= raw_size` 时选择 PXA | `artifacts/official-pxa-boundary-v027/` |
| 预处理 | Celeste 2 的 `#include` 展开达到逐字节一致 | `scripts/official_preprocess.py`、`tests/test_official_preprocess.py` |
| token | 免费 token 与相邻一元数字规则已实现；限制为 8192 | `scripts/official_preprocess.py` |
| `.p8 → payload` | v0.2.7 的 11/11 受控样本与 Celeste 2 完整 payload byte-exact | `artifacts/compatibility/` |
| `SAVE @URL` | `c`、`g`、字母表、padding、RLE 和长度限制已实现 | `scripts/save_url.py`、`tests/test_save_url.py` |
| runtime 复用 | 公共 runtime 可配不同 payload；宿主换卡采用 fresh VM | `public/player-sdk.js`、browser artifacts |
| 同 VM 多卡 | 预挂载卡带可由 Lua `LOAD()` 切换 | `artifacts/browser/multicart-load-*.json` |
| 任意 payload 热换 | `_cartdat` 替换 + reset 不成立 | `artifacts/browser/hot-switch-reset-verification.json` |
| command 9/drop | raw `.p8` 和合法 `.p8.png` 均未完成动态加载 | `artifacts/browser/command-9-format-differential-verification.json` |
| `.p8.png` | 是 32 KiB payload 容器，不是源码归档 | `public/p8-png.js`、`scripts/p8_png_check.py` |
| 浏览器编译 | Pyodide 0.26.2 + 固定编译器归档可离线工作 | `public/compiler/manifest.json` |
| Web IDE | 代码、资源、运行、项目归档均有可运行原型 | `docs/IDE.md` |
| 独立媒体栈 | 纯数据 PCM/WAV 与 renderer；EDU 0.2.7 已覆盖音频逐 sample、图形逐 pixel exact（含 `tline` 和 state/readback corpus）；`.p8.png` 完整 payload round-trip | `docs/INDEPENDENT-MEDIA-STACK.md`、`docs/EXACT-V027.md` |

## 文档导航

- [V027-COMPILER-REPRODUCTION.md](V027-COMPILER-REPRODUCTION.md)：独立编译器、PXA、
  预处理、token 和 `SAVE @URL` 的精确规范与操作手册。
- [INDEPENDENT-MEDIA-STACK.md](INDEPENDENT-MEDIA-STACK.md)：不依赖官方 runtime 的音频
  合成器、软件渲染器和 `.p8.png` 生成器。
- [ARCHITECTURE.md](ARCHITECTURE.md)：浏览器编译器、player、项目模型和资源边界。
- [COMPLETION-AUDIT.md](COMPLETION-AUDIT.md)：原始任务逐项完成度与未承诺范围。
- [PLAYER_API.md](PLAYER_API.md)：播放器 API 和 VM 生命周期。
- [IDE.md](IDE.md)：Web IDE 的数据流、持久化和当前功能。
- [ROADMAP.md](ROADMAP.md)：产品化路线，而不是格式研究待办。
- [`../FINDINGS.md`](../FINDINGS.md)：完整实验过程、失败分支和历史证据。

## 已经不应继续沿用的旧猜测

以下说法已经被新证据否定：

- “代码达到 80 bytes 就使用 PXA”：错误。同一代码长度可以分别得到 raw 和 PXA。
- “Shrinko8 PXA 只能做到语义兼容”：已被官方算法移植替代；v0.2.7 当前 oracle 为
  wire-byte exact。
- “官方与独立编译器的 include 只差无意义换行”：换行规则现已复现，Celeste 2 展开和
  完整 payload 均逐字节一致。
- “复杂卡带仍必须依赖官方 CLI”：对已经锁定的 v0.2.7 编译范围不成立；CLI 现在主要用作
  新版本或新边界的 oracle。
- “`SAVE @URL` 包含整个 32 KiB ROM”：错误。`c` 只编码所选 code stream，`g` 单独编码
  sprite 像素；其他资源不进入 URL。

## 仍然成立的边界

- 所有 byte-exact 结论都锁定 PICO-8 v0.2.7 和已记录的 binary/runtime hashes。
- 技术复刻不授予 PICO-8 runtime、商标或官方资源的再分发许可。
- `SAVE @URL` 可见长度上限为 2039；能编译的卡带不一定能装进 URL。Celeste 2 实测需要
  24,793 字符，因此只能使用 `.p8`、`.p8.png` 或 payload。
- WebAudio 的可听结果仍受浏览器用户手势策略影响；资源 transport 通过不等于声音输出已
  跨浏览器验证。
- 宿主侧任意 payload 的同 VM 热换仍未找到稳定接口；fresh VM 是支持路径。

## 最短可信验证

```bash
cd web-runtime
./scripts/run_no_cli_all.sh
```

该入口验证编译器归档、47 个 Python tests、JS 静态检查、官方 payload 对照、Celeste 2、
PXA、multicart、`.p8.png` 语义、release manifest 和 provenance。只有采集新的官方 oracle
时才需要本机正版 PICO-8。
