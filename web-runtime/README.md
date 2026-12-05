# PICO-8 Web Runtime Research

本目录用实际导出和浏览器实验研究：能否把本人正版 PICO-8 的官方
HTML/JavaScript/WebAssembly 导出拆成可复用的浏览器 runtime 与独立 cart payload，
并把它用于动态卡带播放器和后续 Web IDE。

研究不绕过 PICO-8 的购买、授权或 DRM，不从零实现 Lua 解释器，也不把技术可行性等同于
官方 runtime 的再分发许可。完整证据、十项问题的逐条回答和 Web IDE 路线评估见
[`FINDINGS.md`](FINDINGS.md)。

## 已验证结论

PICO-8 v0.2.7 的本批官方 Web 导出可以拆成：

1. 一份跨卡带一致的 JavaScript runtime；
2. 一份 11 个样本逐字节相同的 WASM；
3. 每张卡带一个固定 32 KiB 的 `_cartdat` byte payload。

只替换 A 导出中的 `_cartdat` 为 B 的 payload，浏览器会运行 B 内容，而 A 的 runtime、
WASM、HTML 和卡带名保持不变。`public/` 中的最小原型进一步把两个 32 KiB cart 与单份
JS/WASM 分开保存并运行。

IDE 现在包含本地多项目、模板、文件夹路径、主文件选择、快照历史、搜索替换、行跳转、
语法高亮、自动编译、源码限额提示、可点击诊断、虚拟按键与输入映射。Sprite/map/flags/
music/SFX/label 编辑会写回 `.p8` 对应资源段，因此再次编译和导出不会丢失；同时仍可导出
`.cart` 或带可编辑标签图的 160×205 `.p8.png`。`.p8.png` 能恢复 32 KiB payload，但不能
恢复源文本。

项目归档现在使用 `pico8-web-runtime.project` v2；旧 v1 归档仍可导入并明确记录迁移来源。
IDE 支持替换导入，以及 `rename`/incoming-wins/current-wins 三种文件冲突合并策略，合并结果
会返回冲突和重命名审计信息。

当前宿主换卡级别是“重建页面/VM，但复用同一 URL 的公共 runtime 文件”；当前 VM
可以通过 `Module.pico8Reset()` 重启。另一个独立的正向实验验证了官方 bundled-cart
语义：将两个 payload 预挂载到同一个 VM 后，主卡 Lua 调用
`load("multicart_load_data.p8")` 会在不重建 iframe、document 或 Emscripten `Module`
的情况下切到第二张卡。证据见 `artifacts/browser/multicart-load-verification.json`。
这是一条“卡带控制的同 VM LOAD”路径，不是宿主 JavaScript 任意换卡 API；直接改写
`_cartdat/_cartname` 后调用 `Module.pico8Reset()` 仍重启原卡带，证据见
`artifacts/browser/hot-switch-reset-verification.json`。
官方 command-9 drop bridge 已做格式差分：raw `.p8` 和真实合法 `.p8.png` 都能到达
`p8_drop_file`/`codo_command=9`，但都没有产生新的 `run_cart`；这条失败证据不再归因于
源码格式，见 `artifacts/browser/command-9-format-differential-verification.json`。

本轮已新增独立编译链：固定版本的 MIT Shrinko8 直接把 `.p8`（含 `#include`、资源段和
PXA/raw code）写成 32768-byte cart，不调用 PICO-8 CLI 或 `pico8.dat`。11 个受控样本的
资源区和解压后 Lua 全部与官方 payload 一致；Celeste 2 的 45K 展开 Lua 也已通过独立
PXA 解压验证，并在共享官方 runtime 中启动、响应 X 输入。生成结果和 manifest 位于
`artifacts/independent-payloads/`。

本轮还加入了 `samples/music_resource.p8` 与 `public/music-resource-smoke.html`：在不调用
官方 CLI 的情况下，独立编译器生成的 `__music__` 字节为 `92 b4 d6 78`，浏览器中官方
runtime 读到相同的 `peek(0x3100..0x3103)`，并报告 `stat(57)=true`。这证明资源传输和
runtime 的音乐状态路径已接通；它不是可听波形或官方 PXA 逐字节一致性的证明。该页面是
开发兼容性 smoke；发布版本把同一份无 CLI 生成的 payload 放在
`public/carts/music_resource.cart`，并通过 manifest/service worker 做同源加载和 provenance
校验。独立编译 artifact 仍保存在 `artifacts/independent-payloads/` 供审计。

浏览器编译 Worker 现在对请求串行化，并在每个请求前清空 Pyodide `/workspace`；因此一个
项目不能意外复用上一个项目遗留的 include 文件。`public/compiler-state-smoke.html` 已在
本地 Pyodide 中验证“有效 include → 缺失 include 必须失败 → 下一次有效编译恢复”，并同时
验证两个并发请求各自返回正确文件名；证据为
`artifacts/browser/compiler-state-verification.json`。这项门禁只证明 Worker 状态隔离和
请求关联，不把它误写成完整 IDE 协同编辑解决方案。

## 实验环境

- 操作系统：macOS 26.5.1 (Build 25F80)
- PICO-8 app：`/Applications/PICO-8.app`
- CLI：`/Applications/PICO-8.app/Contents/MacOS/pico8`
- PICO-8 版本：0.2.7（本机 `Info.plist` 和官方手册一致）
- 官方手册：`/Users/qiaosu/Downloads/pico-8/pico-8_manual.txt`
- 手册 SHA-256：`7d10b93e24010ec779d49d42a59a320d59f0a61a01d343c1ab1db4e6840e0d74`
- Python：3.14；Node.js：26；另使用系统 `file`、`shasum`、`strings`、`cmp`、`xxd`
- 本机没有 `wasm-objdump`/`wasm2wat`/`wasm-tools`；WASM 接口由 Node 原生
  `WebAssembly.Module.imports/exports` 读取，没有安装全局依赖

完整环境探测和手册命令依据在 `artifacts/environment/`。

本机官方手册确认的 CLI 形式是：

```text
pico8 [switches] [filename.p8]
pico8 mygame.p8 -export "mygame.html"
```

本研究的实际导出命令为：

```text
/Applications/PICO-8.app/Contents/MacOS/pico8 sample.p8 -export "sample.html"
/Applications/PICO-8.app/Contents/MacOS/pico8 sample.p8 -export "-w sample.html"
```

当前 macOS headless 会话需要 SDL dummy 驱动；脚本会把它写进每个 `command.txt`：

```bash
SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy ./scripts/export_multicart_load.sh
```

该命令按官方手册的 `EXPORT MYGAME.HTML DAT1.P8 ...` 语法生成真实 bundled HTML/JS/WASM，
并自动提取 2×32 KiB payload。

每次命令、stdout、stderr 和 exit status 都保存在
`exports/<sample>/{default,wasm}/`。22 次正式导出全部 exit 0。

## 差分样本

`samples/` 包含 11 张差分样本，以及 2 张 bundled multicart `LOAD()` 验证卡：

- `empty.p8`：只清屏；
- `constant_a.p8` / `constant_b.p8`：只改 `123456` 为 `654321`；
- `sprite_a.p8` / `sprite_b.p8`：Lua 相同，只改四个 sprite 像素；
- `map_a.p8` / `map_b.p8`：只改一个 map cell；
- `sfx_a.p8` / `sfx_b.p8`：只改一个 note；
- `length_short.p8` / `length_long.p8`：Lua 长度显著不同。
- `multicart_load_main.p8` / `multicart_load_data.p8`：主卡在运行中调用
  `LOAD("multicart_load_data.p8")`，用于同一 VM 正向验证。

每个样本有最小 label，因为实际 exporter 对没有 label 的 HTML 导出会提示
`please capture a label first`。这个发现的 smoke 记录保存在 `exports/empty/smoke/`。

## 目录

```text
samples/       11 张最小差分 .p8 卡带
exports/       官方 default/WASM 导出物，以及每次导出的命令和输出
scripts/       环境探测、导出、清单、差分、提取、替换和原型构建脚本
artifacts/     hashes、offsets、payload、strings、WASM 接口、日志和截图
experiments/   成功的 payload swap 与保留的失败热加载/iframe 实验
public/        复用单份 runtime.js/WASM 的双卡带播放器
external-carts/ 固定来源与哈希的外部复杂卡带研究 fixture
references/    FAKE-08 等外部实现的版本固定对照记录
tests/         解压与格式验证测试
docs/          产品架构、IDE/API、路线图和 requirement completion audit
```

## 一条命令复现

前提是当前机器安装了正版 PICO-8，或通过 `PICO8_BIN` 指定其 CLI：

```bash
./scripts/run_all.sh
```

这会依次：

1. 收集环境信息；
2. 用官方 CLI 重导出全部 11 个样本的 default 和 WASM 版本；
3. 用官方 CLI 生成 bundled `LOAD()` 多卡 HTML/JS/WASM，并提取两个固定 payload；
4. 构建共享 runtime 原型；
5. 生成文件清单、32 KiB payload、解压 Lua、受控 diff、strings 和 WASM 接口清单；
6. 生成 A-runtime/B-cart 替换实验和 bundled/runtime 归一化比较。

脚本更新目录内的派生文件但不删除现有文件。若 PICO-8 不在默认位置：

```bash
PICO8_BIN=/path/to/pico8 ./scripts/run_all.sh
```

如果已有官方导出物、只想验证无 CLI 路线，不会启动 PICO-8：

```bash
./scripts/run_no_cli_all.sh
```

它覆盖解码、独立编译、复杂卡带、PXA 编码比较、边界报告、兼容性矩阵、cart 资源偏移
检查和 Python/JavaScript 语法检查。兼容性报告在 `artifacts/compatibility/`。

浏览器编译状态隔离 smoke：

```text
http://127.0.0.1:8123/public/compiler-state-smoke.html
```

构建带来源校验的静态发布目录（不调用官方 CLI）：

```bash
python3 scripts/build_release.py
```

输出在 `artifacts/release/site/`，并写出 `release-manifest.json`。PWA service worker 缓存
同源 runtime、WASM、compiler archive、固定版本 Pyodide 核心和 IDE 壳，因此发布站点可以
在首次启动时不访问 CDN；`compiler-worker.js?pyodide=cdn` 只保留为显式诊断 fallback。
发布后可独立运行 `python3 scripts/check_release.py`，逐文件复核 release manifest 的
size/SHA-256、32 KiB cart、无 CLI provenance 和 service-worker precache 标记。

浏览器验证是交互步骤，不由 `run_all.sh` 假装完成。重建后启动静态服务器：

```bash
python3 -m http.server 8123 --bind 127.0.0.1
```

然后打开：

```text
http://127.0.0.1:8123/public/?cart=a
```

验证预挂载卡的同一 VM `LOAD()`：

```text
http://127.0.0.1:8123/public/multicart-load-smoke.html
```

该页面默认使用本地 Pyodide 编译两张 fixture；追加 `?source=official` 时改用官方 CLI
bundled 导出提取出的两个 payload。两种模式都会等待官方 runtime 的异步 `LOAD()`，结果分别
写入 `artifacts/browser/multicart-load-verification.json` 和
`artifacts/browser/multicart-load-official-verification.json`（浏览器自动化运行后手工更新
artifact）。

选择 A/B 后点击官方三角形 Play；`Restart` 调用当前 VM 的
`Module.pico8Reset()`。必须通过 HTTP 运行，不能依赖 `file://`。

## 可单独运行的实验

只刷新分析结果：

```bash
./scripts/analyze_exports.sh
```

从任一导出目录自动提取 cart：

```bash
./scripts/extract_cart_payload.py exports/constant_a \
  -o artifacts/constant_a-cart-payload.bin
```

从 payload 或官方 export JS 解码 Lua，并与原 `.p8` 验证：

```bash
./scripts/decompress_cart_code.py \
  artifacts/payloads/length_long-cart-payload.bin \
  -o artifacts/code/length_long.lua \
  --expected-p8 samples/length_long.p8
```

生成 A runtime + B payload 的替换导出：

```bash
./scripts/swap_cart_payload.py \
  exports/constant_a exports/constant_b \
  experiments/swapped-a-runtime-b-cart --mode wasm
```

重建最小播放器：

```bash
./scripts/build_prototype.py
```

重跑 Celeste Classic 2 复杂卡带实验：

```bash
./scripts/run_complex_cart_experiment.sh
```

不调用 PICO-8 CLI，生成受控样本和 Celeste 2 的独立 payload：

```bash
python3 scripts/verify_independent_compiler.py
python3 scripts/build_independent_celeste2_player.py
```

主要通用脚本：

- `inspect_exports.py`：递归列文件大小、SHA-256 和 `file` 类型；
- `binary_diff.py`：公共前/后缀、差异 byte 数、连续差异区间；
- `text_diff.py`：生成真正的 unified diff；export JS 会先转成逐行 hex cart 视图；
- `extract_strings.py`：可打印字符串和指定关键字搜索；
- `extract_cart_payload.py`：解析 `_cartdat`，验证 32 KiB 对齐并写 manifest；
- `decompress_cart_code.py`：解码 raw、legacy `:c:\0` 与 PXA code block；
- `summarize_code_verification.py`：汇总逐 cart Lua/source 一致性；
- `compare_runtimes.py`：跨全部样本验证 runtime/HTML/WASM 归一化一致性；
- `inspect_wasm.mjs`：用 Node 原生 API 列 WASM imports/exports；
- `format_runtime.py`：生成格式化副本，不覆盖官方导出；
- `compare_pxa.py`：对官方与独立编译 payload 做 decoded/wire 两层比较；
- `capture_official_pxa_boundary.py`：生成 v0.2.7 的 76..90-byte 官方 raw/PXA oracle；
- `summarize_pxa_boundary.py`：汇总内容相关选择与 `pxa_size <= raw_size` tie 规则；
- `official_pxa.py`：Lexaloffle MIT PXA compressor 的 Python 移植；
- `official_preprocess.py`：v0.2.7 include 换行与 token 计数规则；
- `save_url.py`：复现 `SAVE @URL` 的 `c` Base64、`g` sprite RLE 和长度限制；
- `pico8_compile_server.py`：无官方 CLI 的本地 JSON 编译 API；
- `build_browser_compiler_assets.py`：打包固定编译器归档，并校验仓库内 Pyodide 核心 hash；
- `fetch_pyodide_assets.py`：按固定 URL/SHA-256 下载或离线校验 Pyodide 0.26.2 及 MPL-2.0 许可证；
- `run_no_cli_all.sh`：运行无 CLI 编译、PXA 和静态验证套件；
- `export_multicart_load.sh`：用正版 CLI 生成 bundled `LOAD()` HTML/JS/WASM，并提取 payload；
- `build_compatibility_report.py`：生成官方金样与独立编译器的语义/字节级兼容矩阵；
- `build_release.py`：校验 runtime/cart/compiler hash 并复制静态发布目录；
- `swap_cart_payload.py`：只替换 `_cartdat` values body 并记录前后 hashes。
- `compile_p8.py`：用固定 Shrinko8 版本把 `.p8` 编译成 32 KiB raw/PXA cart，不启动官方 CLI；
- `verify_independent_compiler.py`：对照 11 个官方 payload，并验证 Celeste 2 include 展开。

复现 `SAVE @URL`（默认只使用临时 payload，不留下中间文件）：

```bash
python3 scripts/save_url.py samples/sprite_b.p8
```

## 关键产物

- 完整结论：`FINDINGS.md`
- 研究结论索引：[`docs/RESEARCH-INDEX.md`](docs/RESEARCH-INDEX.md)
- v0.2.7 编译/PXA/预处理/URL 复刻规范：
  [`docs/V027-COMPILER-REPRODUCTION.md`](docs/V027-COMPILER-REPRODUCTION.md)
- 独立音频、软件渲染和 `.p8.png` 媒体栈：
  [`docs/INDEPENDENT-MEDIA-STACK.md`](docs/INDEPENDENT-MEDIA-STACK.md)
- 原始任务逐项完成度审计：`docs/COMPLETION-AUDIT.md`
- 全量文件清单：`artifacts/inventory/export-inventory.{json,md}`
- 跨卡带 runtime 报告：`artifacts/runtime-comparison.{json,md}`
- 11 个二进制 payload：`artifacts/payloads/`
- 11 个解码 Lua、manifest 与汇总验证：`artifacts/code/`
- FAKE-08 源码对照与 Android 采用边界：[`../android-app/docs/FAKE-08-ANALYSIS.md`](../android-app/docs/FAKE-08-ANALYSIS.md)
- 五组二进制差分：`artifacts/diffs/`
- 五组 unified text diff：`artifacts/text-diffs/`
- 格式化 runtime：`artifacts/formatted-runtime.js`
- WASM imports/exports：`artifacts/wasm-{imports,exports}.txt`
- 疑似入口与调用关系：`artifacts/suspected-entrypoints.md`
- 成功替换实验：`experiments/swapped-a-runtime-b-cart/`
- Celeste 2 复杂卡带导出/解压/共享 runtime 实验：`experiments/complex-cart-celeste2/`
- 独立编译器产物：`artifacts/independent-payloads/`；独立编译 Celeste 2 播放页：
  `experiments/complex-cart-celeste2/player-independent/`
- 固定第三方源码和许可证：`third_party/SHRINKO8.md`、`third_party/shrinko8/`
- 热加载失败证据：`experiments/hot-load-command-9/`
- 官方 bundled `EXPORT` 成功产物、无 SDL dummy 的 exit-134 对照：`artifacts/official-export-multicart-attempt.json`
- 官方 bundled 导出文件：`exports/multicart_load_main/official-wasm/`；提取 payload：
  `artifacts/payloads/multicart_load_main-cart-payload*`
- 官方 bundled 与单卡 runtime/WASM 归一化比较：`artifacts/multicart-load-runtime-comparison.{json,md}`
- 官方/独立 bundled payload 比较：`artifacts/multicart-load-pxa-comparison.{json,md}`
- 无官方 CLI 浏览器编译入口：`public/compiler.html` + `scripts/pico8_compile_server.py`
- 可复用核心层：`public/core/project-model.js` 负责项目/归档领域规则，
  `public/core/runtime-core.js` 通过注入的 compiler/player 端口编排编译与运行；
  `scripts/core_architecture_check.mjs` 验证核心层不依赖浏览器 UI/存储全局。
- 纯浏览器编译入口：`public/compiler.html` + `public/compiler-worker.js` +
  `public/compiler-client.js`；复杂卡带 smoke：`public/compiler-smoke.html`
- Player SDK：`public/player-sdk.js`；生命周期 smoke：`public/player-sdk-smoke.html`
- 多卡带容器：`scripts/pack_multicart.py`、`Pico8Player.loadCarts()`；浏览器 smoke：
  `public/multicart-sdk-smoke.html`；同一 VM 的 bundled Lua `LOAD()` 正向验证：
  `public/multicart-load-smoke.html`、`artifacts/browser/multicart-load-verification.json`
- 代码优先 Web IDE：`public/ide.html`、`public/ide.js`、`public/project-store.js`、`docs/IDE.md`；
  IndexedDB/localStorage 迁移与 `*.p8proj.json` 项目归档 smoke：`public/ide-persistence-smoke.html`
- Cart 资源格式与编辑器：`public/cart-format.js`、`public/cart-format-smoke.html`；IDE 的
  Sprite/Map/Flags/Music/SFX 面板支持直接 payload 编辑与 `.cart` 导出；
- `.p8.png` payload 容器：`public/p8-png.js`、`public/p8-png-smoke.html` 和
  `scripts/p8_png_check.py`；浏览器 round-trip 证据见
  `artifacts/browser/p8-png-verification.json`；
- 兼容性矩阵：`artifacts/compatibility/compatibility-report.{json,md}`；
- 离线/发布：`public/service-worker.js`、`public/pwa-manifest.json`、
  `artifacts/release/release-manifest.json`；
- Player 双 VM 启动证据：`public/player-start-reload-smoke.html`、
  `artifacts/browser/player-start-reload-verification.json`
- Player 宿主 pause/resume、音频唤醒和 sound toggle smoke：`public/player-controls-smoke.html`、
  `artifacts/browser/player-controls-verification.json`
- 独立 WebAudio 用户手势 smoke：`public/audio-gesture-smoke.html`
  `artifacts/browser/audio-gesture-verification.json`
- 输入/音频/持久化兼容性边界：`public/input-audio-persistence-smoke.html`、
  `artifacts/browser/input-audio-persistence-verification.json`
- PICO-8 `cartdata()` 跨 disposable iframe 持久化：`public/save-persistence-smoke.html`、
  `artifacts/browser/save-persistence-verification.json`
- 输入视觉差分诊断：`public/input-visual-smoke.html`（`animated_input`、`animated_fixed`、
  `frame_counter`、`animated_simple`、`animated_modulo`、`animated_printh`、`raw_input`、
  `raw_input_update`、`raw_input_draw_if`、`raw_color`），
  `artifacts/browser/input-visual-verification.json`、
  `artifacts/browser/input-visual-raw-verification.json`、
  `artifacts/browser/input-visual-update-verification.json`、
  `artifacts/browser/input-visual-draw-if-verification.json`、
  `artifacts/browser/input-visual-color-verification.json`、
  `artifacts/browser/input-visual-differential-verification.json`
- IDE 编译并运行证据：`artifacts/browser/ide-verification.json`
- 浏览器日志与网络证据：`artifacts/browser/`
- 浏览器编译验证：`artifacts/browser/no-cli-compiler-browser-verification.json`
- 同源自包含 Pyodide 浏览器验证：`artifacts/browser/no-cli-compiler-local-pyodide-verification.json`
- 本地缓存冷启动/编译基线：`public/compiler-performance-smoke.html`、
  `artifacts/browser/no-cli-compiler-performance-verification.json`
- 音乐资源兼容性验证：`public/music-resource-smoke.html`、
  `artifacts/browser/music-resource-verification.json`
- 复杂 Celeste 2 编译 API 验证：`artifacts/browser/no-cli-compiler-celeste2-api-verification.json`
- PXA 编码级比较：`artifacts/pxa-comparison.md`；官方 raw/PXA 边界证据：`artifacts/pxa-boundary.md`；
  独立编译器边界扫描：`artifacts/pxa-boundary-sweep.md`
- 浏览器截图：`artifacts/screenshots/final-shared-runtime-cart-{a,b}-render.png`
- 独立编译 Celeste 2 浏览器证据：`experiments/complex-cart-celeste2/independent-browser-verification.json`
- 独立编译 Celeste 2 运行截图：`artifacts/screenshots/complex-cart-celeste2-independent-level.jpg`
- Restart 双 run 日志/截图：`artifacts/browser/prototype-cart-b-restart.log`、
  `artifacts/screenshots/final-shared-runtime-cart-b-restart-render.png`

## 当前建议与限制

Web IDE 现在有两条可执行路线：

1. 近期生产路线仍可用正版 PICO-8 CLI，获得官方逐字节 payload；
2. 无 CLI 路线已有独立 `.p8 → 32KiB payload` 编译器原型，适合作为本地工具或服务端
   backend 接入同一播放器。

无 CLI 浏览器入口现在有两层：纯浏览器 Worker 是产品主线，本地服务端是调试适配器。

纯浏览器入口：

```bash
python3 -m http.server 8123 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8123/public/compiler.html
# 复杂卡带 smoke: http://127.0.0.1:8123/public/compiler-smoke.html
```

页面可编译示例或上传 `.p8`/include 文件，再把返回 payload 放入共享播放器运行。源码不
通过 `/api/compile` 上传；编译在 Worker 内完成。默认加载仓库内固定的 Pyodide 0.26.2
核心，只有显式给 Worker 加 `?pyodide=cdn` 才访问固定 CDN。浏览器验证已记录
`pyodide_mode=local`、`official_cli_invoked=false`、
32768-byte payload、`mount_embedded_cart` 和 `run_cart current_filename`。

代码优先 IDE 入口：

```bash
python3 -m http.server 8126 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8126/public/ide.html
```

IDE 使用原生 textarea、IndexedDB/localStorage、BrowserCompiler Worker 和 Pico8Player；顶部
以 `Code / Resources / Run` 切换工作区。Sprite、Map、Flags、Music、SFX 和 Label 会直接从
主 `.p8` 建模，首次 Compile 前也能编辑，并以事务方式写回源码及兼容的已编译资源。
SFX 与当前 Music Pattern 可通过独立 Web Audio 模块在 Resources 内即时试听；该轻量预览
用于快速编辑反馈，最终音色仍以 Run 中的 PICO-8 runtime 为准。
Code 对 `.p8` 使用不含资源段的源码投影，编辑时再无损合并回完整文档；IDE 内嵌 Run 同时
隐藏独立播放器使用的 Cart A/B 调试浮层。
Compile 明确显示 `official_cli_invoked=false`，Run 会创建新 VM 并复用公共 runtime URL。
详见 [`docs/IDE.md`](docs/IDE.md)。

本地服务端仍可用于调试或 Tauri 后端：

```bash
./scripts/run_browser_compiler.sh --port 8124
```

独立编译器已经覆盖官方 PXA 压缩、资源段、PICO-8 字符编码、`#include` 和 token 统计。
Pyodide 核心和标准库
已作为版本化 MPL-2.0 第三方资产纳入 release，并由 `public/compiler/manifest.json` 记录
逐文件大小/hash。v0.2.7 tiny-ROM oracle 已
证明 raw/PXA 选择不是固定 80-byte 阈值：同一长度会因内容而不同，官方在 PXA 大小与 raw
相等时选择 PXA。基于 Lexaloffle 公开的 MIT PXA compressor snippet 所作的移植，与本机
PICO-8 v0.2.7 的 30 个边界 oracle、11 个受控 payload 和 Celeste 2 复杂 payload 逐字节一致；
Celeste 2 的 `#include` 展开也与官方 45,733-byte 结果一致。该结论锁定 v0.2.7，升级版本仍需
重跑 golden tests，并审查 Shrinko8、PXA snippet
及官方 runtime 的许可证/再分发边界。Tauri/Electron 可在两条路线之间提供 fallback；
纯浏览器 Worker 已完成同源自包含原型，冷启动约 13 MB 的体积是当前产品的明确成本。

尚未完成：宿主侧同 VM 任意换卡、command 9 异步 loader 的成功调用、自动化环境下的可听音频、
输入与 save persistence 的跨 runtime 版本完整兼容矩阵，以及官方 runtime 的产品再分发许可；
当前 PICO-8 v0.2.7 已有最小输入消费与跨 disposable iframe `cartdata()` 通过证据。
PICO-8 升级后必须重跑全套 golden diff、payload swap 和浏览器验证。
