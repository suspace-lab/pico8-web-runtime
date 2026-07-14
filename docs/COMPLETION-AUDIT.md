# Requirement completion audit

审计日期：2026-07-15。本文把原始研究任务逐项映射到仓库中的可复现实验和当前边界，
不把未完成项用“高概率”表述成已验证事实。

## 已完成并有证据的阶段

| 原始要求 | 级别 | 证据 |
| --- | --- | --- |
| 检查 PICO-8 安装、版本和 CLI 形式 | 已完成 | `/Applications/PICO-8.app`、v0.2.7；`artifacts/environment/`；`exports/*/command.txt` |
| 生成最小差分卡带 | 已完成 | `samples/` 中 11 张差分卡，另有 `multicart_load_main/data.p8` |
| 官方 HTML/WASM 导出和完整文件清单 | 已完成 | `scripts/export_samples.sh`、`artifacts/inventory/export-inventory.{json,md}`；22 次单卡导出 exit 0 |
| runtime/cart 边界和 payload 提取 | 已完成 | `_cartdat` 32,768 个十进制 byte；`scripts/extract_cart_payload.py`；`artifacts/payloads/` |
| 文本/二进制 diff、hash、字符串和 WASM 接口 | 已完成 | `scripts/binary_diff.py`、`text_diff.py`、`extract_strings.py`、`inspect_wasm.mjs`；`artifacts/diffs/`、`artifacts/wasm-*` |
| A runtime + B payload 替换 | 已完成 | `scripts/swap_cart_payload.py`；`experiments/swapped-a-runtime-b-cart/`；浏览器 A/B 运行证据 |
| 静态加载/重启接口分析 | 已完成 | `artifacts/suspected-entrypoints.md`；`Module.pico8Reset()` 正向、无 named WASM cart export |
| command-9/drop bridge 实验 | 已完成为负向边界 | raw `.p8`、合法 `.p8.png` 和真实 `FileReader` 路径均无新 `run_cart`；`artifacts/browser/command-9-format-differential-verification.json` |
| bundled multicart 的同 VM `LOAD()` | 已完成 | 官方 CLI bundled export 由 `scripts/export_multicart_load.sh` 生成；`artifacts/multicart-load-runtime-comparison.{json,md}` 证明它复用单卡 WASM/runtime；`artifacts/browser/multicart-load-official-verification.json` 和本地编译对照均为 `same_iframe/document/module=true` |
| 复用单份 runtime 的动态播放器 | 已完成 | `public/player-sdk.js`、`public/bootstrap.js`、`public/runtime/`、`public/carts/`；fresh VM 复用 runtime |
| 无官方 CLI 独立 `.p8 → 32 KiB payload` | 已完成为语义兼容原型 | Shrinko8 MIT 固定版本、`scripts/compile_p8.py`、Pyodide Worker；Celeste 2 浏览器证据 |
| Web IDE 第一版 | 已完成为可运行原型 | `public/ide.html`、`project-store.js`、资源编辑器、归档 v2、`.p8.png` round-trip |
| 本地自包含浏览器编译 | 已完成 | `public/compiler/pyodide/0.26.2/`、`public/compiler-worker.js`；`pyodide_mode=local` artifact |
| 自动化脚本、测试、release 和 Git 管理 | 已完成 | `scripts/run_no_cli_all.sh`、`scripts/run_all.sh`；官方单卡/多卡和无 CLI 套件均纳入入口；unittest + 静态检查与 release manifest 可复现 |

## 已知未完成或刻意不承诺

- 宿主侧“把任意新 payload 注入当前 VM”的热切换 API 尚未找到；宿主选卡仍是销毁/创建
  iframe/VM。不能把 bundled Lua `LOAD()` 当作该 API。
- command-9 的异步 callback 为什么不完成尚未定位；它不是产品依赖。
- 官方 bundled 多卡 `EXPORT` 已在 SDL dummy headless 配置下生成真实 HTML/JS/WASM 和
  2×32 KiB payload；无 dummy 的 exit 134 只复现为 macOS AppKit/SDL 环境问题。完整命令、
  stdout/stderr、失败对照和成功产物均在 `artifacts/official-export-multicart-attempt.json`。
- 独立编译器的资源/解压代码语义已覆盖当前 fixture，8/11 受控 payload 达到 wire-byte
  exact；完整 token-limit、raw/PXA 选择规则和所有版本的官方 bitstream 复刻仍未完成。
- 自动化浏览器里的 WebAudio 仍受 `AudioContext` 用户手势策略影响；资源 transport 已验证，
  可听波形和跨版本完整兼容矩阵未完成。
- 官方 runtime 的产品再分发/品牌许可仍需单独取得书面确认；本仓库只保存本人正版导出研究证据。

## 最短复现路径

```bash
./scripts/run_no_cli_all.sh
python3 -m http.server 8130 --bind 127.0.0.1
```

然后打开 `public/multicart-load-smoke.html`；默认路径验证本地独立编译器，追加
`?source=official` 则验证官方 CLI 提取的 bundled payload；两者都应为 `status=ok`、
`same_document=true`、`same_module=true`。官方 CLI 单卡/多卡研究若需重做，使用：

```bash
PICO8_BIN=/Applications/PICO-8.app/Contents/MacOS/pico8 ./scripts/run_all.sh
```

`run_all.sh` 会调用 `scripts/export_multicart_load.sh`；在 macOS 无窗口会话中脚本自动使用
`SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy`。无 dummy 的原始 exit-134 对照仍固定保存。
