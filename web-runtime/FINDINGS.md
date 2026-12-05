# FINDINGS — PICO-8 v0.2.7 Web Runtime / Cart Payload

> 本文件保留完整实验日志。按问题域整理的维护入口见
> [`docs/RESEARCH-INDEX.md`](docs/RESEARCH-INDEX.md)；v0.2.7 编译器、PXA、预处理、token
> 与 `SAVE @URL` 的当前精确规范见
> [`docs/V027-COMPILER-REPRODUCTION.md`](docs/V027-COMPILER-REPRODUCTION.md)。

> 研究日期：2026-07-15。除“开源路线候选”外，本文结论均来自本机正版 PICO-8
> v0.2.7 的实际导出、字节差分、静态分析和浏览器实验。推断和未解决项会明确标注。

## 结论先行

已验证可以把 PICO-8 v0.2.7 的官方 Web 导出拆成：

1. 一份卡带无关的 JS runtime；
2. 一份所有样本逐字节相同的 WASM；
3. 每张卡带一个固定 32 KiB 的 `_cartdat` payload。

只替换 A 导出里的 `_cartdat` 为 B 的 payload，可以在不改 runtime/WASM 的情况下运行
B。最终原型保存一份 241,703-byte runtime JS、一份 729,399-byte WASM，以及两份各
32,768-byte cart；A/B 页面都经浏览器验证成功。

没有验证成功“宿主 JavaScript 任意指定 `.p8` 的同一运行中热换”。不过，官方 bundled
multicart 语义已经单独验证：主卡 Lua 调用 `load("multicart_load_data.p8")` 后，第二张
预挂载卡在同一个 iframe、document 和 Emscripten `Module` 内运行。官方 shell 内另有
dropped-cart command 9，但直接 data URL、同源 HTTP URL，以及官方 `p8_drop_file` 的真实
FileReader 路径三种调用都停在异步加载入口。当前可靠级别是：

- **已成功：重建页面/VM，同时复用同一份 runtime 文件和独立 payload。**
- **已成功：当前 VM 内 `Module.pico8Reset()` 重启。**
- **已成功：同一 VM 内由卡带 Lua `LOAD()` 触发的 bundled-cart A → B 切换。**
- **未成功：宿主侧不重建 VM 的任意 A → B 热切换。**

因此 Web IDE 的近期推荐变为：路线 A 作为官方逐字节兼容 fallback；路线 B 已有可运行的
独立编译器原型，可继续推进纯浏览器 Web IDE；ESP32/完全开源目标仍单独推进路线 C。

## 阶段 0：环境与官方命令依据

### 环境

- macOS 26.5.1 (Build 25F80)
- PICO-8 app：`/Applications/PICO-8.app`
- CLI：`/Applications/PICO-8.app/Contents/MacOS/pico8`
- 版本：0.2.7（`Info.plist` 和本机官方手册均为 0.2.7）
- 本机手册：`/Users/qiaosu/Downloads/pico-8/pico-8_manual.txt`
- 手册 SHA-256：`7d10b93e24010ec779d49d42a59a320d59f0a61a01d343c1ab1db4e6840e0d74`
- 可复现环境记录：`artifacts/environment/`

官方手册确认：

```text
pico8 [switches] [filename.p8]
pico8 mygame.p8 -export "mygame.html"
```

`-export` 无界面执行 EXPORT 后退出；`EXPORT -W MYGAME.HTML` 生成 WASM + JS，且需要
HTTP server。手册还明确支持最多 32 个 bundled carts，并允许卡带 Lua 内调用
`LOAD("GAME2.P8")`，但这不等于宿主 JavaScript 热加载 API。

在当前 macOS headless 会话中不设置 SDL dummy 驱动时 exporter 会在 AppKit 初始化阶段
以 exit 134 退出；设置 `SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy` 后可稳定 exit 0。
正式单卡和 bundled 多卡命令均保留了环境变量、stdout/stderr 和 exit status。

## 阶段 1：差分样本与实际导出

### 样本

`samples/` 有 11 张 cart-version-41 文本卡带：

- `empty.p8`
- `constant_a.p8` / `constant_b.p8`：仅 `123456` ↔ `654321`
- `sprite_a.p8` / `sprite_b.p8`：Lua 相同，仅 4 个 sprite 像素变化
- `map_a.p8` / `map_b.p8`：仅一个 map cell 变化
- `sfx_a.p8` / `sfx_b.p8`：仅一个 note 数据变化
- `length_short.p8` / `length_long.p8`：Lua 长度显著不同

所有样本带最小 label，原因是实际 exporter 对无 label 的 HTML 导出只输出
`please capture a label first`，不生成文件。该失败和成功 smoke export 都保留在
`exports/empty/smoke/`。

### 导出

`scripts/export_samples.sh` 对 11 张 cart 各执行两次：

```text
pico8 sample.p8 -export "sample.html"
pico8 sample.p8 -export "-w sample.html"
```

共 22 次调用，全部 exit 0；每次的 `command.txt`、`stdout.log`、`stderr.log`、
`exit-status.txt` 均保存在 `exports/<sample>/{default,wasm}/`。

本研究没有保存足够严谨的性能计时 artifact，因此不报告单次编译数字。正式产品应另做
冷/热进程、不同 cart 大小和并发条件下的 CLI latency benchmark；这里保存的证据只证明
22 次导出全部成功，不把文件时间戳当作精确性能测量。

## 阶段 2：导出文件结构与一致性

### 每次实际生成的文件

| 模式 | 文件 | 实测大小 |
|---|---|---:|
| default | `<name>.html` | 42,741–42,748 B（名称长度导致变化） |
| default | `<name>.js` | 1,669,278–1,669,813 B |
| `-W` | `<name>.html` | 与同 cart default HTML 逐字节相同 |
| `-W` | `<name>.js` | 307,810–308,351 B |
| `-W` | `<name>.wasm` | 固定 729,399 B |

完整 size、SHA-256、MIME/file 类型清单：

- `artifacts/inventory/export-inventory.json`
- `artifacts/inventory/export-inventory.md`

### Runtime 一致性

- 11 份 WASM **逐字节相同**：
  - size：729,399 B
  - SHA-256：`bcaf84b38af47bf0a32e02f8455714a2ce6b0868d2c3c1be0ecf2a15512ab92b`
- default JS 从首个 `var Module=` 起：
  - 固定 1,603,171 B
  - 11 份完全相同
  - SHA-256：`534339e2f9761d2ebec854d32812024eede1dd0c3b8191ae668d0c8189ed9a07`
- WASM JS 从 `var Module=` 起唯一 cart-specific 内容是
  `var wasmBinaryFile="<sample basename>.wasm"`；把这一处统一替换为字面量
  `var wasmBinaryFile="<name>.wasm"` 后，11 份 canonical runtime 均为 241,704 B，
  SHA-256 `f901190958a1872d0b9c7302f8463b8df25e9bcff961f685ebb396176701f0c5`
- 最终原型从 empty 导出提取的实际 runtime suffix：
  - `public/runtime/runtime.js`
  - size 241,703 B
  - SHA-256 `9f870fb7c16ea27c328070761c6da28eff5493361494a04168506a26eb33b1dd`

HTML 内嵌 player plate 和 label PNG；本批最小 label 一致。把所引用的 JS 文件名归一化
后，11 份 HTML 相同。

上述跨样本断言不是手工抽查：`scripts/compare_runtimes.py` 会对 11 份 default/WASM
header、runtime、HTML 和 WASM 重新计算；完整逐样本结果在
`artifacts/runtime-comparison.{json,md}`。二进制区间报告在 `artifacts/diffs/`，真正的
unified text diff（`.p8`、HTML、逐行 hex 化的 export JS）在 `artifacts/text-diffs/`。

## 阶段 3：Runtime / Cart Payload 边界

### 精确语法

所有 default/WASM JS 都从下面的结构开始：

```js
var _cartname=[`constant_a.p8`];
var _cdpos=0; var iii=0; var ciii=0;
var _cartdat=[
  // 32768 个十进制 0..255 整数
];

var Module=...
```

不要依赖固定 JS offset：十进制数是 1–3 位，源码压缩与资源内容会改变文本长度。边界
应按 `_cartdat=[` 和其后首个 `];` 解析。

代表性 0-based offsets：

| 样本 | `_cartdat` 声明 | values 区间 | `];` | `var Module` |
|---|---:|---:|---:|---:|
| empty | 65 | [79, 66103) | [66103, 66105) | 66107 |
| constant_a/b | 70 | [84, 66181) | [66181, 66183) | 66185 |
| length_short | 72 | [86, 66159) | [66159, 66161) | 66163 |
| length_long | 71 | [85, 66638) | [66638, 66640) | 66642 |
| sprite_a/b | 68 | [82, 66253) | [66253, 66255) | 66257 |

同一卡带的 default/WASM JS 在 `var Module` 前逐字节相同。

### Payload 格式

已验证：

- `_cartdat` 恰好 32,768 个 0..255 十进制整数。
- 逐项转 byte 即得固定 32 KiB cart memory image。
- 它不是 Base64、hex 字符串、WASM data segment，也不是变长容器。
- runtime 明确读取 `_cartdat.length / 32768` 作为 cart 数，并顺序读取每个 byte；静态上
  可表达多个连续 32 KiB block。
- 未观察到 cart-wide checksum、内容相关 index 或随受控资源差分改变的长度字段。

自动提取：

```bash
./scripts/extract_cart_payload.py exports/constant_a \
  -o artifacts/constant_a-cart-payload.bin
```

脚本验证语法、byte 范围、32 KiB 对齐，生成二进制和带 JS offsets/SHA 的 manifest。
全套 payload 位于 `artifacts/payloads/`。

### 受控资源差分

| 样本对 | 32 KiB payload 的唯一差异 |
|---|---|
| constant A/B | `0x430d..0x4312` 六字节 ASCII `123456` → `654321` |
| sprite A/B | `0x00c1/0x00c2`、`0x0101/0x0102` 四字节 |
| map A/B | `0x2007`: `01` → `02` |
| sfx A/B | `0x3200`: `fc` → `eb` |
| length short/long | 从代码区 `0x4300` 起；共 331 个 positional differing bytes |

这给出实验证据：gfx 位于低地址、map 差分在 `0x2000` 区、SFX 差分在 `0x3200`
区、代码从 `0x4300` 开始。逐对文本/二进制 diff 在 `artifacts/diffs/`。

### Payload SHA-256

```text
empty         3eae44608f7012e0a392294c453e4b5c2eaf56917455daaf440e3c70782df752
constant_a    dc4a058e67f13d8cf89e6846b5da19e51b013e7ba36677356d30d725d9e05bd6
constant_b    34d7a6e4d4d72a96d7709024bfacdcd292732baaf7f05a8b691535d748599fdc
sprite_a      5eb7a944b6a582991c27b7540e7532f8adb28dd4ca04e43fd01096741bbb97dd
sprite_b      64f96bbbe953009f2bab45f05175bd1a596861c7f857ff5561d2374f41480e5c
map_a         a9c906b5dc67805986af47241256a94b31b8fabfa8dbed25a0369cb0185a82a7
map_b         5a4dff5a3a7fd4f9aa8889e3d7cb47c754fdb69ea3d2ee93a1d9b593be07fbe1
sfx_a         c00a2568f46c3845738a1fbcf3156519d31a787420201da80240062ce0db9a73
sfx_b         8c2f9552a0465df7f6d3ad5451f4f95f2d37ff5a07d2ecd0381d9eab400fb178
length_short  75dd762a9617bb04d524c9a4c42a26664acc6c87a167f1484a9264101c4e623d
length_long   547612324fe99f2e48cbf64a46e4271553ac22e098564198b3587a0583f2a985
```

### Lua 是文本、PXA 压缩数据，还是字节码？

不是统一的 token/bytecode：

- empty、constant、map、length_short 的 `__lua__` 在 `0x4300` 逐字节原样出现，随后
  以 NUL 补齐。例如 constant 的六个数字直接是 ASCII 差分。
- sprite、sfx、length_long 以 `00 70 78 61`（`\0pxa`）开头，后接两个 big-endian
  16-bit 字段。FAKE-08 的 decoder 将它们解释为“解压后 Lua byte 数”和“包含 8-byte
  header 的编码块 byte 数”；本研究已用官方导出逐字节验证该解释。

| 样本 | 前 8 bytes | 源 Lua bytes | 非 NUL code block bytes |
|---|---|---:|---:|
| sprite | `00 70 78 61 00 58 00 58` | 88 | 88 |
| sfx | `00 70 78 61 00 60 00 5a` | 96 | 90 |
| length_long | `00 70 78 61 08 40 01 4c` | 2112 | 332 |

`scripts/decompress_cart_code.py` 移植了 [FAKE-08 `source/cart.cpp`](https://github.com/jtothebell/fake-08/blob/814991a2571ad3970e386cef48f3b148aa1c27b9/source/cart.cpp#L82-L148) commit
`814991a2571ad3970e386cef48f3b148aa1c27b9` 的 `pxa_decompress()`（该源码继续注明算法
来自 Zepto8），实现 LSB-first bitstream、move-to-front literal、literal run 和
back-reference。验证结果：

- 11 个官方 v0.2.7 payload 全部成功还原；
- 5 个为 PXA、6 个为 raw；
- 每份解码结果都与对应 `samples/*.p8` 的 `__lua__` 段逐字节相同；
- length_long 从 332-byte PXA block 还原为 2,112-byte Lua，SHA-256
  `edddd397020c98657e7dda27a3f93abbe82f19334a98c43e12833570231ed585`。

因此 PXA 的 header、两个长度字段和解压算法已从“高概率推断”升级为实验验证。自动报告：
`artifacts/code/verification.{json,md}`；逐 cart Lua/manifest 在 `artifacts/code/`；测试为
`tests/test_decompress_cart_code.py`。FAKE-08 对照记录在
[`../android-app/docs/FAKE-08-ANALYSIS.md`](../android-app/docs/FAKE-08-ANALYSIS.md)。
后续分析已解决 v0.2.7 的官方 **PXA 压缩器**和 raw/PXA 选择规则，并把 `#include` 展开及
token 免费项规则接入独立编译器；详见下方“路线 B”及
`artifacts/official-pxa-boundary-v027/`。

关键字搜索也体现了编码层次：cart-specific JS 本身是十进制数组，所以不含连续的
`secret_value` 文本；转回 byte 后，A/B payload 都在 `0x4300` 命中 `secret_value`，并在
`0x430d` 分别命中 `123456` / `654321`。完整正/负命中记录在
`artifacts/search-results.{txt,json}`。

## 阶段 4：Payload 替换实验

`scripts/swap_cart_payload.py` 以 constant A 的 WASM 导出为 base，只替换 `_cartdat`
values body 为 B：

```bash
./scripts/swap_cart_payload.py \
  exports/constant_a exports/constant_b \
  experiments/swapped-a-runtime-b-cart --mode wasm
```

manifest 证明：

- 输出 payload SHA 与官方 B 相同：`34d7a6e...`。
- A runtime suffix 与输出 runtime suffix 逐字节相同：
  `8873f65991f3997c71c3a45cbaa7a2afc945f716d4b5f5e32db8c34f88a4850d`。
- A 的 HTML、`_cartname`、WASM 都保留。
- 不需要修 checksum、offset、index 或内部长度字段。

浏览器日志显示 swapped export 挂载名仍是 `constant_a.p8`，但 content id 是
`9e0018ed678d4f207cc687a29f25eda6501ea27b`；独立运行 B payload 时得到同一 content
id。这是“运行了 B 内容”的独立动态证据。完整日志：
`experiments/swapped-a-runtime-b-cart/browser-console.json`。

## 阶段 5：Runtime 静态接口

### WASM

Node 原生 WebAssembly API 实测：

- imports：56
- exports：34
- exports 只有 `_main`、malloc/free/memcpy/memset、mixer、时间/环境、stack 和 dynCall
  等通用 Emscripten 接口。
- 没有 named `load_cart`、`load`、`reset_vm`、`restart`。

证据：

- `artifacts/wasm-imports.txt`
- `artifacts/wasm-exports.txt`
- `artifacts/wasm-interface.json`
- `artifacts/strings.txt`

### JS

- 有 `Module.ccall`，无 `cwrap`。
- 有标准 FS/run/callMain API。
- 有 `Module.pico8Reset()`；它设置 `codo_command=1`。
- 浏览器验证 Restart 保持 URL/当前 B cart，并再次输出
  `run_cart current_filename: b.p8`；新保存的日志中共有两条 run 记录。

以 `public/runtime/runtime.js` 为基准的 0-based byte offsets：

| 入口/机制 | offset | 证据与判断 |
|---|---:|---|
| `preRun()` | `0x134b3` | 读取 `Module.preRun` 队列；通用 Emscripten 生命周期，不是 cart loader |
| `postRun()` | `0x136bc` | 读取 `Module.postRun` 队列；同上 |
| `_cartdat.length/32768` | `0x14579` | runtime 取得 embedded cart 数量 |
| 顺序读取 `_cartdat[_cdpos-1]` | `0x145b2` 附近 | payload byte 数据流进入 WASM |
| `_cartname[ciii]` | `0x145fe` | 同步传入每个 embedded cart 文件名 |
| `Module.pico8Reset` | `0x14686` | 设置 `codo_command=1` |
| dropped-cart 字符串桥 | `0x153eb` | 将 `p8_dropped_cart` / name 分配并复制到 WASM heap |
| `FS.staticInit()` | `0x38470` | Emscripten 虚拟文件系统初始化 |
| `Module.ccall` | `0x3a51a` | 已导出；`cwrap` 未找到 |
| `Module.callMain` | `0x3a87a` | 最终调用 WASM `_main` |
| `onRuntimeInitialized` | `0x3abf1` | 通用宿主 hook，随后 `callMain` |

HTML 自身是 player/input/audio shell，内嵌 label 图并只引用 cart-specific JS；cart bytes
不在 HTML 或 WASM 中。JS 顶部的 `_cartname/_cartdat` 通过上表 `ASM_CONSTS` 数据流供
WASM 读取。关键字、字符串和 offsets 的机器可读结果在 `artifacts/search-results.*`。

格式化副本（原文件未覆盖）：`artifacts/formatted-runtime.js`。入口点详情：
`artifacts/suspected-entrypoints.md`。

### Dropped-cart command 9：静态存在、动态失败

官方 HTML 定义：

- `p8_dropped_cart`
- `p8_dropped_cart_name`
- FileReader data URL 完成后 `codo_command=9`

runtime 将这两个字符串拷入 WASM；WASM strings 包含 `dropped.p8`、
`loaded cartridge (%d chars)`、future version/code size 错误。这是很强的内部 loader
证据。

但是三次实际尝试都失败：

1. 直接传入 FileReader 形状的 Base64 data URL；
2. 同源 HTTP `.p8` URL；
3. 通过官方 `p8_drop_file` 处理器传入真实浏览器 `File`，走完整 FileReader 路径。

三种尝试的保存日志都只到 `loading url_str: ...`，没有 `loaded cartridge` / 新
`run_cart`；真实 FileReader 实验还明确记录了 `File a.p8 (278 bytes)` 和
`data:text/plain;base64,...`。随后 `pico8Reset()` 仍运行 `empty.p8`。完整证据在
`experiments/hot-load-command-9/browser-console-file-drop-2026-07-12.json`，因此不把
command 9 当作可用公开接口。
随后对一个真实的 `genend.p8.png`（9,266 B、160×205 RGBA）重复了同一实验：官方
`p8_drop_file` 仍只消费到 `codo_command=9`，没有新的 `run_cart` 或文件名。两种
payload 表示的对照矩阵见 `artifacts/browser/command-9-format-differential-verification.json`；
PNG 原始日志见 `experiments/hot-load-command-9/browser-console-png-file-drop-2026-07-15.json`。
因此“失败只是因为传入 raw `.p8` 文本”的解释已被排除，但 command 9 的异步 callback
内部原因仍未定位。
原始失败文件、console、network 记录在 `experiments/hot-load-command-9/`；两种格式的
差分摘要见 `artifacts/browser/command-9-format-differential-verification.json`。因此不把
command 9 当作可用公开接口。

### 同一 iframe 的 reset / payload 覆盖探针

为排除“command 9 失败但 reset 可能重新读取全局 payload”的可能性，新增了更小的浏览器
实验 `public/hot-switch-reset-smoke.html`：

1. 在第一个 iframe 中运行 `music_resource.p8`，确认 `MUSIC_BYTES`、`MUSIC_STAT57` 和
   `run_cart current_filename: music_resource.p8`；
2. 保留同一个 iframe，暂停 host loop，改写 `_cartdat`、`_cartname`，调用官方公开的
   `Module.pico8Reset()`，再恢复 loop；
3. 对照地用 `Pico8Player.load()` 创建第二个 iframe 运行 `save_persistence_fresh.p8`。

结果是：同一 iframe 身份保持不变，但 reset 后仍输出原卡带的 `MUSIC_*` 和原文件名，完全
没有 `SAVE_VALUE`/`SAVE_SET`；新 iframe 控制组则输出 `save_persistence_fresh.p8` 和
`SAVE_VALUE`（第一次干净 key 还会输出 `SAVE_SET:42`，重复运行因 cartdata 持久化可能直接
是 `SAVE_VALUE:42`）。这把当前边界从“command 9 失败”收紧为“已知 reset 也不重新挂载全局
payload”。原始结果见 `artifacts/browser/hot-switch-reset-verification.json`。
产品语义因此明确为：换卡创建新 VM，复用缓存的 runtime.js/WASM；同 VM 热切换仍是
宿主侧未支持/未验证的能力。这里不能把 bundled `LOAD()` 与宿主热换混为一谈。

### Bundled multicart 的同 VM `LOAD()` 正向实验

为验证官方手册中“最多 32 张 bundled carts、Lua 可调用 `LOAD()`”的实际行为，新增了
两个最小卡带：`samples/multicart_load_main.p8` 在第 30 帧调用
`load("multicart_load_data.p8")`，`samples/multicart_load_data.p8` 提供不同的 `_draw()`。
官方 CLI 通过 `scripts/export_multicart_load.sh` 生成了真实的 HTML/JS/WASM bundled export；
提取结果为 2×32 KiB、cart names 为 `multicart_load_main.p8` 和
`multicart_load_data.p8`。浏览器页面的 `?source=official` 模式加载这份提取 payload，
而默认模式仍用本地 Pyodide/Shrinko8 重新编译两张卡。两种来源都通过 `Pico8Player.loadCarts()`
预挂载到同一 iframe。浏览器实验等待异步加载并严格比较切换前后的 iframe、document 和
`contentWindow.Module` 身份。

结果全部为真：`same_iframe=true`、`same_document=true`、`same_module=true`。同一份 runtime
日志依次包含：

```text
payload ready: 2 cart(s), 65536 bytes
mount_embedded_cart: multicart_load_main.p8 (166 chars)
mount_embedded_cart: multicart_load_data.p8 (62 chars)
run_cart current_filename: multicart_load_main.p8
-> returning vdisk file: multicart_load_data.p8 (rb)
-> returning vdisk file: multicart_load_data.p8 (r)
run_cart current_filename: multicart_load_data.p8
```

固定结果见 `artifacts/browser/multicart-load-verification.json`（独立编译）和
`artifacts/browser/multicart-load-official-verification.json`（官方 CLI 提取）；可复现
bundle 见 `artifacts/multicart/load-main-data.cartpack` 及其 manifest。官方导出的完整文件和
payload manifest 位于 `exports/multicart_load_main/official-wasm/` 与
`artifacts/payloads/multicart_load_main-cart-payload*`。这个结果把产品边界收紧为：
“预先知道文件名并把卡带放进同一虚拟磁盘时，卡带自身可以在同一 VM 内 LOAD 另一张卡”；
它没有暴露一个可由宿主随时传入任意 payload 的公开 API，也不能替代 command-9 失败实验。
本轮也按手册语法实际尝试了官方 `EXPORT` bundled 命令；无 SDL dummy 的失败和 dummy
环境下的成功都记录在 `artifacts/official-export-multicart-attempt.json`。官方导出与独立
编译结果的 PXA/资源/解码代码比较见 `artifacts/multicart-load-pxa-comparison.{json,md}`。
官方 bundled 与单卡官方导出的 WASM 和归一化 runtime/HTML 对照见
`artifacts/multicart-load-runtime-comparison.{json,md}`；该报告的全部 invariant checks 为
`true`。

## 阶段 6：动态播放器原型

### 最终结构

```text
public/
  index.html
  bootstrap.js
  manifest.json
  README.md
  runtime/
    runtime.js       241,703 B（单份）
    empty.wasm       729,399 B（单份）
  carts/
    a.cart            32,768 B
    b.cart            32,768 B
```

`public/player.html` 也被保留，但它是失败 iframe 变体的未引用旧 shell；最终入口
`public/index.html` 不会加载它，`manifest.json` 也把它列为 legacy unreferenced file。

`bootstrap.js` 获取所选 32 KiB payload 与公共 runtime，在内存中按官方结构合成一个
classic-script Blob，再让官方 player shell 启动。这样可以保持 exporter 的“header +
runtime 同一 script compilation unit”行为，同时磁盘/网络上只存一份 runtime。

宿主换卡通过 `?cart=a` / `?cart=b` 重建顶层页面和 VM；这条路径不是热切换。若应用预先
调用 `loadCarts()` 挂载多个命名 payload，则卡带自身可以用官方 `LOAD()` 在当前 VM 内切换；
这条 bundled 路径见上一节。Restart 在当前页面内调用 `Module.pico8Reset()`。

### 浏览器验证

- A：`mount_embedded_cart: a.p8`，随后 `run_cart current_filename: a.p8`；画面显示
  `-7616`（123456 在 PICO-8 16:16 数值范围中的 wrap）。
- B：`mount_embedded_cart: b.p8`，随后 `run_cart current_filename: b.p8`；画面显示
  `-1039`（654321 的 wrap）。
- B audio bridge：WebAudio sample rate 48,000，buffer size 1,024。
- in-app browser 的 shell AudioContext 报 `suspended`；音频回调链已建立，但未把“实际
  可听到声音”作为已验证结论。
- `codo_keys_init`、mouse/video handlers 完成初始化；本次 constant cart 不消费输入，
  所以没有对具体按键效果做功能断言。
- Restart 不导航，并再次运行 `b.p8`。
- 最终 B 请求中，`b.cart` 返回 200，公共 `runtime.js` 和 `empty.wasm` 均返回 304；
  runtime URL 没有随 cart 改变。

证据：

- `artifacts/screenshots/final-shared-runtime-cart-a-render.png`
- `artifacts/screenshots/final-shared-runtime-cart-b-render.png`
- `artifacts/screenshots/final-shared-runtime-cart-b-restart-render.png`
- `artifacts/browser/prototype-cart-a.log`
- `artifacts/browser/prototype-cart-b.log`
- `artifacts/browser/prototype-cart-b-restart.log`
- `artifacts/browser/prototype-network.log`
- `artifacts/browser/verification.md`

### 失败的 iframe 变体

iframe 变体结构上也复用了公共文件，但 in-app browser 中 iframe WebAudio 一直 suspended，
runtime 停在 sound init；顶层 shell 不受这一问题影响。失败版本保存在
`experiments/iframe-shared-runtime/`。

### 外部复杂卡带验证：Celeste Classic 2

为避免结论只建立在几十字节的合成样本上，2026-07-11 从
[EXOK/Celeste2](https://github.com/ExOK/Celeste2) commit
`f3820ba29c04e63813815c898dac60b18a3a8bd5` 取得仓库标注为最终发布卡带的
`celeste2.p8`。原文件 26,938 B、SHA-256
`35b39f1b7ac84acc1cbda7b6892adf7cbfeba5b8642fa9deb135057515df449a`，通过 7 个
`#include` 组成实际游戏代码。上游 revision 未见清晰顶层 license 文件，因此只作为本地
兼容性 fixture，不作再分发结论。

本机官方 PICO-8 v0.2.7 `-w` 导出 exit 0：

- 32 KiB payload SHA-256：
  `31cca2b11a656630960bd72d3de73a10b1cad217061dd3b833aa42de10d97d03`；
- PXA encoded block 12,324 B，成功解压为 45,733 B include-expanded Lua；
- 解压 Lua SHA-256：
  `264adcac68e2e706b04f3f1e751d1a28e91068d3412f12be11eb231ecf53d5ba`；
- WASM 与已有公共 WASM 逐字节相同；只归一化 `wasmBinaryFile` 后，JS runtime suffix
  与 `public/runtime/runtime.js` 逐字节相同。

共享-runtime player 浏览器实测成功：标题画面渲染，日志挂载
`celeste2-web.p8 (45733 chars)` 并进入 `run_cart`；通过官方 `pico8_buttons` bridge 持续
250 ms 发送 X 后，从标题切换到第一关场景。公共 `runtime.js` / `empty.wasm` 在首次验证
请求中均返回 304。WebAudio 报 48 kHz / 1,024 buffer；未观察到 cart/runtime exception。

完整导出命令、stdout/stderr、payload、decoded Lua、浏览器 console、截图和复现入口在
`experiments/complex-cart-celeste2/`。这把“单份 runtime 能运行不同 cart”的验证范围从
最小样本扩展到含 gfx/map/SFX/music、7 个 include 和 45K 展开 Lua 的真实复杂游戏；它仍
属于重建页面/VM，不证明同 VM 热换。

## 阶段 7：Web IDE 路线评估

### 路线 A：官方 Runtime + 官方 CLI 导出（推荐近期落地）

本研究已证明可行链路：

```text
.p8
→ 本机正版 PICO-8 -export
→ 提取 32 KiB _cartdat
→ 公共 runtime.js/WASM + cart payload
→ 浏览器运行
```

- 难度：低到中；核心脚本和播放器已有原型。
- 延迟：这是额外 CLI 编译步骤；本研究未保存可靠 timing benchmark。产品化前应测冷/热
  启动、不同 cart 大小和并发，并评估常驻进程与 payload cache。
- 纯浏览器：播放阶段是；`.p8` → payload 生成阶段不是。
- 安装要求：生成 payload 的机器必须有正版 PICO-8。
- Tauri/Electron：很适合检测并调用用户已安装的 PICO-8；不要未经许可捆绑或分发
  官方 runtime/CLI，具体分发方式需要单独做授权审查。
- 风险：内部 JS 结构是 version-specific；升级 PICO-8 后必须重新跑 golden diffs、
  payload swap 和浏览器测试。

推荐把它作为 Web IDE 的第一个可交付运行链路。

### 路线 B：官方 Runtime + 独立 `.p8` 编译器（已完成可行性里程碑）

本轮加入固定版本的 [Shrinko8](https://github.com/thisismypassport/shrinko8) MIT 源码，
commit `5bf57274b35f0533413cd03b12204c8765d14372`。它已经提供正向 PXA 压缩、cart section
解析、PICO-8 字符编码、`#include` 预处理、token 统计和 ROM writer。适配入口是
`scripts/compile_p8.py`，明确不启动 PICO-8 CLI、不读取 `pico8.dat`。

已验证：

- cart memory map 和固定 32 KiB 容器正确；小代码可原样放到 `0x4300`。
- raw/PXA 没有固定 byte 阈值。30 个官方 76..90-byte oracle 证明选择取决于内容；候选
  PXA 不大于 raw 时选择 PXA，cycle-86 的 86/86 tie 明确选择 PXA。
- `scripts/official_pxa.py` 移植 Lexaloffle 公开的 MIT PXA compressor snippet；其 hash、
  repeat 查找、MTF literal、1/2-byte lookahead、32-byte raw-block 回退与 v0.2.7 符号/汇编吻合。
- 11/11 个受控 payload 逐字节一致；Celeste 2 的 45,733-byte include 展开和完整 payload
  也与官方 v0.2.7 逐字节一致。
- Celeste 2 的独立 payload 在官方共享 runtime 中真实启动，并
  通过 X 输入进入运行态；浏览器 console 没有 error/exception/rejection。
- `scripts/compare_pxa.py` 对 `sprite_a/b`、`sfx_a/b` 和 `length_long` 做了编码流级比较：
  切换到官方算法移植后，所有列出的 PXA payload 都达到 wire-byte exact。详见
  `artifacts/pxa-comparison.{json,md}`。
- `scripts/capture_official_pxa_boundary.py` 和 `artifacts/official-pxa-boundary-v027/` 保存
  30 个官方边界样本、版本、binary SHA 和 ROM SHA；`scripts/summarize_pxa_boundary.py`
  将结论写入 `artifacts/pxa-boundary.{json,md}`。

仍需继续：

- 扩大 `.p8` section、其他 PICO-8 版本、Lua 方言和 8192 token 极限的官方 golden tests。
- 当前 wire-byte exact 承诺只针对 PICO-8 v0.2.7；其他版本不能外推。
- `scripts/official_preprocess.py` 已复现 include 文件末尾换行保留及官方分隔换行，并实现
  `_count_tokens` 的免费 token 与相邻一元负数/按位非规则；Celeste 2 展开为逐字节金样。
- dropped-cart 内部 parser 若能稳定调用，可能减少工作，但本次动态实验失败，接口也未
  文档化，不能作为产品依赖。

### 无官方 CLI 的浏览器入口（纯浏览器 Worker 已验证）

`public/compiler-worker.js` 和 `public/compiler-client.js` 将固定 Shrinko8 归档加载到
Pyodide Worker，在浏览器内直接返回 payload；`public/compiler-smoke.html` 对 Celeste 2
的 8 个源码/include 文件做复杂卡带 smoke。`scripts/build_browser_compiler_assets.py`
负责生成 `public/compiler/shrinko8-runtime.zip`，不打包官方 CLI 或 `pico8.dat`。

### `SAVE @URL`（v0.2.7）

`scripts/save_url.py` 复现 `_save_cart_to_url` 的两部分参数：`c` 是所选 raw/PXA code stream
使用 `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-` 字母表、保留 `=`
padding 的 Base64；`g` 是 128×128 sprite 像素的行优先 RLE，尾部零像素省略、单 run 最长
67。空 sprite 不写 `g`。完整前缀为 `https://pico-8-edu.com/?c=`，可见 URL 超过 2039
字符时拒绝。`tests/test_save_url.py` 覆盖官方 payload、sprite round-trip 和 67-pixel 分段。

真实浏览器验证：

- `public/compiler.html` 初始化 Pyodide 0.26.2；
- `constant_a.p8` 在 Worker 内编译为 32768 bytes，payload SHA-256
  `dc4a058e67f13d8cf89e6846b5da19e51b013e7ba36677356d30d725d9e05bd6`；
- 页面日志明确显示 `official_cli_invoked=false`；
- 运行页随后记录 `mount_embedded_cart: constant_a.p8 (77 chars)` 和
  `run_cart current_filename: constant_a.p8`；
- 这次验证首次发现并修复了 Pyodide archive extract path 和缺少
  `extract_cart_payload.py` 的 Worker 装载问题。

证据：`artifacts/browser/no-cli-compiler-pyodide-verification.json`。

后续切片已把 Pyodide 0.26.2 的 `pyodide.js`、`pyodide.asm.js`、WASM、stdlib 和
lock manifest 纳入 `public/compiler/pyodide/0.26.2/`，并在
`public/compiler/manifest.json` 中记录逐文件 SHA-256；许可证是仓库内的 MPL-2.0
文件。Worker 默认使用同源目录，只有显式 `compiler-worker.js?pyodide=cdn` 才走 CDN。
`artifacts/release/release-manifest.json` 的 `pyodide_assets` 和 service worker v8 是发布
证据，因此当前静态 release 不再有首次编译 CDN 硬依赖；代价是约 13 MB 的冷启动资产。

真实浏览器复验使用 Worker 查询 `?smoke=local` 绕过旧 Worker 缓存，页面输出
`pyodide_mode="local"`、`pyodide_index=http://127.0.0.1:8130/public/compiler/pyodide/0.26.2/`，
当时再次编译 Celeste 2 的 8 个文件得到 32768-byte PXA payload 和 45,718 decoded code
bytes；后续补齐官方 include 换行规则后，当前结果为 45,733 bytes，并与官方 payload
逐字节相同。当次浏览器验证没有 console runtime error。证据：
`artifacts/browser/no-cli-compiler-local-pyodide-verification.json`。

性能 smoke 在同源 service-worker 缓存已经就绪的浏览器中测得 `init_ms=557`、
`compile_ms=4`、`total_ms=563`（constant_a，278-byte source，32768-byte payload）。这不是
网络冷启动：它只回答“资源已缓存后新 Worker/Pyodide 初始化要多久”，首次安装的约 13 MB
网络成本仍需在目标设备上单独测量。证据：
`artifacts/browser/no-cli-compiler-performance-verification.json`。

### Player SDK 生命周期

`public/player-sdk.js` 将共享 runtime shell 封装为 `Pico8Player`，提供 `load`、`start`、
`restart`、`setButtons` 和 `dispose`。`load` 为每次卡带创建新的 iframe/VM，并直接把
32 KiB payload 交给同源 shell；runtime 通过带 instance 参数的 `bootstrap.js` 向宿主转发
`loaded`、`running`、`restarted`、`log` 和 `error` 事件；SDK 另外提供 shell 级
`started` 与 `disposed` 生命周期事件。

真实浏览器 smoke 已验证：加载 `constant_b.p8`、收到 `running`，调用 `restart` 后再次
收到 `running`，调用 `dispose` 后 iframe 数量为 0。证据：
`artifacts/browser/player-sdk-verification.json`。

这确立了产品级换卡语义：销毁旧 VM、复用同一份 runtime.js/WASM URL；不依赖失败的同 VM
command-9 热加载接口。

### 多卡带 payload 容器（M3 首个切片）

静态分析已经确认 runtime 以 `_cartdat.length / 32768` 计算 embedded cart 数，并按顺序
读取每个 32 KiB block，同时用 `_cartname[ciii]` 读取对应文件名。因此没有必要为多卡带复制
runtime：可以将多个已验证 payload 连续拼接，并生成同形状的 `_cartname` 数组。

实现与证据：

- `scripts/pack_multicart.py` 只接受 1–32 个恰好 32768-byte payload，输出连续 `.cartpack`
  和每项 offset/SHA-256 manifest；`tests/test_multicart.py` 验证 A/B 的 block 边界。
- `Pico8Player.loadCarts()` 将同一组 blocks 注入一个新 iframe；`public/bootstrap.js` 生成
  `_cartname=[...]` 和连续 `_cartdat=[...]`，拒绝非 32 KiB、重复名称和超过 32 项输入。
- `public/multicart-sdk-smoke.html` 在浏览器中编译两个 `.p8`，加载一次 runtime，并检查
  iframe 内 `_cartdat.length / 0x8000 === 2`、两个文件名和首卡带 `running` 事件。

这个结果证明了“单份 runtime + 多个 cart payload”的装载边界，但不等同于同一 VM 内任意
`load()`/`reload()` 热切换；当前稳定换卡仍是新 iframe/新 VM。

### 本地服务端调试适配器

`scripts/pico8_compile_server.py` 提供 `POST /api/compile`：浏览器提交 base64 编码的
`.p8`/`#include` 文件，服务端临时写入后在进程内调用 Shrinko8-backed `compile_p8.py`，
返回 32 KiB payload 和 manifest。它不启动 PICO-8、不读取 `pico8.dat`，也不把用户源码
写回仓库。`public/compiler.html` 提供 sample/upload/compile/run 操作，并把 payload
放入 sessionStorage 后加载 `public/index.html?cart=compiled`，因此复用了同一份
`runtime/empty.wasm`，但每次 run 仍是新 VM 初始化。

浏览器实测证据：`artifacts/browser/no-cli-compiler-browser-verification.json`。页面编译
`constant_a.p8` 得到 32768 bytes、`official_cli_invoked=false`，随后 runtime 日志为
`mount_embedded_cart: constant_a.p8 (77 chars)` 和
`run_cart current_filename: constant_a.p8`。启动方式：
`./scripts/run_browser_compiler.sh --port 8124`，然后访问
`http://127.0.0.1:8124/public/compiler.html`。

同一 API 还接受了 `external-carts/celeste2` 的 17 个 source/include 文件（195,731-byte
JSON request），返回 PXA、45,718 decoded code bytes、payload SHA-256
`00cbfa5a16c9abd4ed185af0b1625e8060d0f4a1a9feb56768d8fd7014b55501`，且
`official_cli_invoked=false`。证据：`artifacts/browser/no-cli-compiler-celeste2-api-verification.json`。

### 代码优先 Web IDE（M4 首个切片）

`public/ide.html`、`public/ide.js` 和 `public/ide.css` 已把编译器与播放器接成一个可操作的
本地闭环：文件树和 textarea → localStorage 项目 → BrowserCompiler Worker → 32768-byte
payload → Pico8Player 新 iframe VM。IDE 的浏览器 smoke 记录了：

- `official_cli_invoked=false`；
- `main.p8` 的 raw code 为 75 bytes，输出为 32768 bytes；
- 页面状态为 `Running main.p8`；
- runtime 日志包含 `mount_embedded_cart: main.p8 (75 chars)` 与
  `run_cart current_filename: main.p8`。

证据：`artifacts/browser/ide-verification.json`。编辑器仍是原生 textarea，但项目存储已经
升级为 IndexedDB + localStorage 迁移/fallback，且有可审计 JSON 项目归档；CodeMirror/Monaco
和 debounced compile 仍未冒充已经完成，Pyodide 0.26.2 同源自包含包已完成并有 hash/release
门禁。

### M5 首个资源与发布切片

`public/cart-format.js` 将已验证的 32 KiB payload 内存图暴露为有边界检查的浏览器模块：
sprite packed nibble 位于 `0x0000..0x1fff`，map 下半部位于 `0x2000..0x2fff`，上半部
按 PICO-8 共享内存规则映射到 `0x1000..0x1fff`，并同时记录 flags/music/SFX 区域常量。
`scripts/cart_format_check.mjs` 和 `public/cart-format-smoke.html` 已验证 nibble 写入、
map 写入、上半部偏移和固定 32768-byte summary。

IDE 的 Cart resources 面板已在真实浏览器编译后验证：编译前导出按钮禁用；编译后可见
resource summary；Sprite/Map/Flags/Music/SFX 五类视图都可读写 payload，SFX 还可写四个
info 字节，并出现 `Asset changed — Run uses the edited payload` 和 dirty 标记。`.cart`
导出携带直接 payload 修改，`.p8` 导出仍只携带源文本。证据：
`artifacts/browser/ide-resource-sections-verification.json`。

`scripts/build_compatibility_report.py` 生成 `artifacts/compatibility/compatibility-report.*`：
11 个官方金样全部达到 wire-byte exact；Celeste 2 也使用已有官方金样确认完整 payload
逐字节一致，runtime_smoke 仅报告独立编译结果。报告把
音乐资源 transport 作为已通过的语义门禁，把可听 WebAudio 和官方 exporter 金样保留为待补门禁；输入与 cartdata persistence 已有独立浏览器证据，
但尚未做跨 runtime 版本 sweep。

`public/service-worker.js`、`public/pwa-manifest.json` 和 `scripts/build_release.py` 已形成
静态发布切片。`artifacts/release/release-manifest.json` 对官方 v0.2.7 runtime、WASM、
cart、Shrinko8 archive 和 Pyodide 核心做 hash/size provenance 校验；service worker v8
缓存所有同源编译资产，因此这是可自包含启动的 release。浏览器冷启动延迟和约 13 MB
下载量仍是需要在目标设备上测量的产品指标。

### `.p8.png` 容器与资源门禁

固定版本 Shrinko8 的 `third_party/shrinko8/pico_cart.py:174-213` 使用 160×205 RGBA8 PNG：
前 32768 个像素的 RGBA 每个低两位拼成一个 cart byte，剩余像素是标签/尾部区域。仓库的
`public/p8-png.js` 只实现这一 payload 位面，`scripts/p8_png_check.py` 用标准库解析 PNG
过滤器和 zlib；它不声称可以恢复 `.p8` 源文本、标签或尾部。`public/p8-png-smoke.html`
对独立编译的 `genend.p8` 做浏览器解码→编码→解码，输入/输出 payload SHA-256 都是
`f3f6318fd10c9fafaedd3687b485f538f7058decc39a0ab4b50cc6b6be9f2157`，尺寸为 160×205；
证据在 `artifacts/browser/p8-png-verification.json`。这把 `.p8.png` 支持限定为 payload
导入/导出，而不是源代码 round-trip。

### 重建 VM 的运行态信号

`Pico8Player.start()` 现在暴露两个不同层级的信号：`started` 表示调用 shell 的
`p8_run_cart()` 后 `p8_is_running` 为真；`running` 表示官方 runtime 的 `Module.print` 回调
输出 `run_cart current_filename`。双 VM smoke 中，第一次和第二次 iframe 都有
`started/running=true` 的 shell 状态；第二次 iframe 的 runtime print 事件仍可能不重复，
因此 IDE 不能只用 `running` 作为唯一启动判据。证据：
`artifacts/browser/player-start-reload-verification.json`。

Player SDK 后续控制切片已补齐 `pause()` / `resume()`、`resumeAudio()` 和 `toggleSound()`。
暂停先发官方 `Module.pico8SetPaused()`，再用 Emscripten `pauseMainLoop/resumeMainLoop` 作为
宿主生命周期兜底；浏览器 smoke 的 `host_paused_after_pause` 与
`host_resumed_after_resume` 均为 true，而该次运行的 `pico8_state.is_paused` 仍为 false，说明
不能把宿主暂停事件误写成 PICO-8 内部状态。音频初始为 `suspended`，未把自动化环境中没有持续
用户激活的 WebAudio 当作 audible 通过。证据：`artifacts/browser/player-controls-verification.json`。

### 输入、音频和持久化边界

`public/input-audio-persistence-smoke.html` 是独立的兼容性门槛，不把偶然成功写成产品
承诺。浏览器实测确认：同源 bridge 将 `pico8_buttons[0]` 置为 `2`，官方 shell 初始化
WebAudio 为 48 kHz、1024 sample buffer；没有持续的真实用户音频 resume 时，AudioContext
保持 `suspended`。第一 VM 能看到 `SAVE_VALUE:0`，但测试卡的 `INPUT_RIGHT` 未出现；第二 VM
有 `p8_is_running=true` 和 `#e_script`，却没有再次观察到 runtime/save print 事件。

证据：`artifacts/browser/input-audio-persistence-verification.json`。这意味着当前 SDK 可
安全承诺 shell 级按钮注入、音频初始化和新 VM 生命周期；Lua 输入消费已有 `_update` 与
语义正确 `_draw` 的最小通过证据；跨 VM save persistence 已由独立干净 key smoke 通过，
而 WebAudio audible 播放仍受浏览器策略限制，不能写成通过。

补充的动态输入 fixture `experiments/player-runtime-smoke/animated_input.p8` 使用独立
Shrinko8 payload，`public/input-visual-smoke.html` 记录了按钮从 `0` 到 `2` 再回到 `0` 的
宿主 bridge 变化。该次真实浏览器运行中，iframe 的 `Browser.mainLoop` 为
`method:rAF/timingMode:1/currentFrameNumber:318/hasFunc:true`，iframe 自己的
`requestAnimationFrame` 也有 `1278` 次调度、`1274` 次回调；但 `pico8_state.frame_number`
一直是 `4`，动态画面 hash 不变，也没有 `INPUT_RIGHT`。较小的 raw-code fixture
`experiments/player-runtime-smoke/raw_input.p8` 则把 `frame_number` 从 `22` 推进到 `136`，
同时确认 `pico8_buttons[0]` 从 `0` 到 `2` 再回到 `0`，但 `btn(1)` 依赖的画面仍不变。
这个样本把布尔值直接传给需要数值参数的 `cls()`，因此不能用于判断 `btn()` 是否被消费；
完整字段见
`artifacts/browser/input-visual-verification.json` 和
`artifacts/browser/input-visual-raw-verification.json`。

进一步的最小对照实验把同一个 `btn(1)` 读取从 `_draw` 移到 `_update`，见
`experiments/player-runtime-smoke/raw_input_update.p8`。在同一 Player SDK、同一 host-setButtons
路径下，真实浏览器结果为 `frame_number:22→136`、按钮 `0→2→0`，画布
`nonBlack:0→16384→0`，状态为 `ok`，证据见
`artifacts/browser/input-visual-update-verification.json`。同时，`raw_color.p8` 的无输入
基线直接绘制 `cls(8)`，确认 payload 执行和画布探针本身正常。当前最小、可复现的输入结论是：
输入桥和官方 runtime 在 `_update` 与语义正确的 `_draw` 路径都已验证。后者见
`experiments/player-runtime-smoke/raw_input_draw_if.p8` 与
`artifacts/browser/input-visual-draw-if-verification.json`；`btn(1)` 为真时画布变为
`cls(8)`，释放后回到黑色。浏览器驱动的 iframe 键盘实验因焦点目标在跨文档切换时变化而被
驱动拒绝，未作为输入通过证据。该无输入基线的完整浏览器结果保存在
`artifacts/browser/input-visual-color-verification.json`；其状态为 `partial` 是因为 smoke
故意要求输入产生视觉变化，而不是因为 payload 或绘制失败。

#### cartdata 跨 VM 持久化

新增 `experiments/player-runtime-smoke/save_persistence_fresh.p8`，在干净的 cartdata key 上
先读取 `0`、写入 `42`，再由 `Pico8Player.dispose()` 销毁第一个 iframe 并创建第二个 VM。
第二个 shell 的官方 runtime 日志读取到 `SAVE_VALUE:42`；两次都经过
`/user_data/cdata/` 的 IDBFS 挂载。结果为 `status:ok`，证明 `cartdata()/dset()/dget()` 可以
跨 disposable iframe 复用同源持久化。之前 `runtime_smoke.p8` 的 partial 是旧 key 已被填充
以及父页面 log event 在第二次启动时有时错过，不是 save 数据丢失。证据见
`artifacts/browser/save-persistence-verification.json` 和 `public/save-persistence-smoke.html`。
该 smoke 使用 iframe 内 `#prototype-log` 作为最终日志来源，避免把消息时序误判成 runtime 失败。

#### WebAudio 用户手势边界

`Pico8Player.resumeAudio()` 已增加同源同步路径：在用户点击处理器内直接调用 shell 的
`p8_create_audio_context()` 和 `AudioContext.resume()`，同时保留 `postMessage` fallback。
`public/audio-gesture-smoke.html` 的实际浏览器结果为：runtime 已运行，点击前后均为
`AudioContext.state: suspended`、`sampleRate:48000`，且没有 `audio` 事件。由此只能确认官方
shell 的音频初始化和唤醒入口可调用；当前 in-app browser 环境仍受 autoplay policy 限制，
不能把 audible audio 写成通过。证据见 `artifacts/browser/audio-gesture-verification.json`。

#### 音乐资源 transport 门禁

`samples/music_resource.p8` 只提供一个最小 `__music__` 资源和运行时探针。
`scripts/compile_p8.py` 在无 CLI 路径下生成固定 32768 字节 payload；其
`0x3100..0x3103` 为 `[146, 180, 214, 120]`（十六进制 `92 b4 d6 78`）。
`public/music-resource-smoke.html` 在真实浏览器中加载该 payload 后，官方 runtime 输出
`MUSIC_BYTES:146,180,214,120` 与 `MUSIC_STAT57:true`，且 `run_cart current_filename`
出现、无 runtime 错误。证据保存在 `artifacts/browser/music-resource-verification.json`，
并由 `tests/test_music_fixture.py` 复核 payload 长度、资源偏移和解压代码。
这条门禁证明的是 `__music__` 数据到官方 runtime 内存及 `stat(57)` 的语义路径；没有把
浏览器 `AudioContext` 的 suspended 状态写成可听音频通过，也没有声称与官方 exporter 的
PXA/music wire bytes 逐字节相同。页面实际从 `public/carts/music_resource.cart` 同源加载；
独立编译 artifact 仅用于审计，发布 manifest 和 service worker 都已覆盖这份 32 KiB cart。

#### 动态输入失败的最小化定位

新增的 `frame_counter`、`animated_simple`、`animated_modulo` 和 `animated_printh` 四个
对照样本全部为 `ok`：帧号推进、`pico8_buttons[0]` 的 `0→2→0` 变化、画布差分和
`INPUT_RIGHT` 日志都可复现。最后只改一处的 `animated_fixed.p8` 将
`print("right "..btn(1))` 改为 `print("right "..tostr(btn(1)))`，结果同样为 `ok`，
帧号 `22→44→64→136`，画布在按下时变化，且看到 `INPUT_RIGHT`。因此，原始
`animated_input` 的 partial 不是 runtime、`requestAnimationFrame` 或输入桥故障，而是
卡带代码把 `btn()` 返回的布尔值直接用于字符串连接，触发 Lua 类型错误。完整矩阵和
运行参数见 `artifacts/browser/input-visual-differential-verification.json`。

### IDE 项目持久化与归档（M6 首个切片）

`public/project-store.js` 已把 IDE 的项目模型从单一 localStorage 记录升级为 IndexedDB
`pico8-web-runtime.ide/projects/default`，首次读取会迁移旧 key，IndexedDB 不可用时仍有
localStorage fallback。存储层对文件名、文件数、UTF-8 源码大小和 32768-byte payload 做
边界校验；没有调用官方 CLI。

`public/ide.html` 增加 Import/Export project。当前归档是可审计 JSON：schema
`pico8-web-runtime.project` v2，包含 `{files, active}` 和可选的单个 base64 payload 元数据；
`readProjectArchive()` 仍接受 v1 并明确返回 `migratedFromVersion: 1`。它不是 `.p8`、`.p8.png`
或 ZIP，不会从 payload 伪造 Lua 源码；资源编辑后的 payload 可以被保留并在导入后直接
Run/export。`mergeProjects()` 已通过 `rename`、`replace`、`keep` 三种显式冲突策略合并
source files，并返回冲突和重命名审计列表。真实浏览器 smoke 已验证 v2 round-trip、v1 migration、
rename/replace merge、IndexedDB 读写；证据见 `artifacts/browser/ide-persistence-verification.json`。

### 编译 Worker 状态隔离与并发门禁

长生命周期 Web Worker 原先会把每次请求的源文件写到同一个 Pyodide `/workspace`，如果前一
个项目有 `#include lib.lua`，后一个项目可能错误地命中遗留文件。现已在每次编译前用
Pyodide `shutil.rmtree("/workspace")` 清理并重建目录，并用 `compileQueue` 串行化请求；失败
请求仍按原始 `id` 返回，队列可以继续服务后续请求。

`public/compiler-state-smoke.html` 的真实浏览器结果为：

- 首次带 `lib.lua` 的 include 编译得到 32768-byte payload；
- 下一次省略 `lib.lua` 时明确失败，错误为 `cannot open included cart at: /workspace/lib.lua`；
- 再次带回 `lib.lua` 能恢复到 32768-byte payload；
- 两个并发请求分别返回 `a.p8`、`b.p8`，且均标记 `official_cli_invoked: false`。

证据：`artifacts/browser/compiler-state-verification.json`；静态门禁为
`tests/test_worker_hardening.py` 与 `tests/test_player_surface.py`。这解决的是编译器状态
隔离，不等同于 IDE 的协同编辑冲突解决。

### 发布包一致性门禁

`scripts/build_release.py` 会把 `public/` 复制到 `artifacts/release/site/` 并生成逐文件
size/SHA-256 manifest；新增的 `scripts/check_release.py` 会在发布后重新读取该 manifest，
校验所有文件、32 KiB cart、`official_cli_invoked: false`，以及 service worker 的 v12
缓存和 `compiler-state-smoke.html` precache 标记。当前本机运行结果为 48 个文件、`status:
ok`。因此此次 Worker 改动没有只停留在开发目录，离线发布副本也经过同样的 provenance
门禁。

### 路线 C：完全开源兼容 Runtime（ESP32/长期独立路线）

2026-07-10 一手仓库核验后的候选：

- [FAKE-08](https://github.com/jtothebell/fake-08)：MIT，C++，支持 `.p8` / `.p8.png`，
  目标是官方不支持的 homebrew 平台，项目仍活跃；兼容性不是 100%，且 README 明确
  一些较新 PICO-8 特性未实现。适合做成熟 API/内存/渲染参考，不是现成 Web IDE runtime。
- [tac08](https://github.com/0xcafed00d/tac08)：MIT、C++11 + SDL2、直接读文本 `.p8`，
  结构较简单、适合嵌入/移植；但 synth/music/部分 memory API 明确缺失。
- [PicoLove](https://github.com/picolove/picolove)：Zlib、LÖVE/LuaJIT，方便桌面/移动；
  README 明确“不 memory compatible”、使用 floating point、旧 cart-version 限制，不适合
  追求官方内存/数值兼容或 ESP32。
- [PicoPico](https://github.com/DavidVentura/PicoPico)：直接以 ESP32 Wrover + 4 MB
  PSRAM 为目标，C/z8lua，并有 Celeste/SFX/预编译 bytecode 实验；很适合 ESP32 专项参考，
  但仓库也明确是学习/WIP 项目。
- [yocto-8](https://github.com/yocto-8/yocto-8)：MIT、C++20、低动态内存、RP2350/PSRAM
  方向；README 明确大多数 cart 仍需修改、音频和 Pico 文件系统尚无实现。适合嵌入式
  架构与内存策略参考，而不是立即替换 Web runtime。

判断：

- 对当前 Web IDE，路线 B 已可用于无 CLI 的本地工具/服务端原型，且纯浏览器 Worker 已
  通过 Pyodide 完成首个可运行切片；路线 A 仍是官方逐字节兼容的 fallback。
- 对 ESP32，官方浏览器 runtime/WASM 并不合适；应单独评估 PicoPico + yocto-8 的内存/
  Lua 策略，并从 FAKE-08/tac08 借 API 和 cart parser。路线 C 对 ESP32 的长期价值高于继续
  逆向官方 runtime。

### 推荐顺序

1. 近期 Web IDE：路线 B 可直接进入本地工具/服务端验证；路线 A 作为官方兼容 fallback，
   二者共用 32 KiB payload cache 和播放器。
2. 建立 PICO-8 版本升级 golden suite：兼容性矩阵已自动化，下一步补 music/input/audio/save
   的官方金样与可视化断言，再加入 swap + A/B browser run。
3. 若要求官方逐字节导出一致：v0.2.7 当前金样已由独立编译器达到；升级 PICO-8 时重跑
   versioned oracle，若发生差异则保留 CLI fallback。
4. ESP32：独立路线 C spike，不与 Web IDE runtime 复用目标绑死。

## 最终十问

1. **官方导出物包含哪些文件？** default 为 HTML+JS；`-W` 为相同 HTML + JS + WASM。
2. **runtime 是否跨 cart 一致？** 是。default suffix 完全一致；WASM JS 只差 wasm
   文件名；WASM 完全一致。
3. **payload 在哪里？** 每个 JS 顶部 `_cartdat=[...]`，位于 `var Module=` 前。
4. **payload 格式？** 32,768 个十进制 byte 的 JS 数组，即固定 32 KiB cart memory image。
5. **能否自动提取？** 能，`scripts/extract_cart_payload.py` 已验证 11 张 cart。
6. **能否替换？** 能；A runtime + B payload 浏览器运行成功，无额外修复字段。
7. **有动态加载接口吗？** 官方 bundled cart 的 Lua `LOAD(filename)` 已在同一 VM 正向验证；
   宿主侧可靠接口仍只有 `loadCarts()` 预挂载、`pico8Reset()` 和重建 VM。command-9
   有静态 loader 迹象但动态实验失败；WASM 无 named cart loader export。
8. **能否复用单份 runtime 跑不同 cart？** 能。宿主侧可重建 VM 复用 runtime；若提前把多张
   命名卡挂进同一虚拟磁盘，卡带 Lua 还可通过 `LOAD()` 在同一 VM 内切换。宿主任意 payload
   的无重建热换仍未解决。
9. **`.p8` → payload 是否依赖官方编译器？** 对已锁定的 v0.2.7 不再是技术必需：独立编译器
   在 11 个受控样本及 Celeste 2 上得到逐字节相同的 32768-byte payload。其他版本不能外推。
10. **Web IDE 最现实路线？** 以纯浏览器 Worker + 路线 B 作为默认开发路径，路线 A
   作为官方逐字节兼容 fallback；ESP32/长期独立性走路线 C。

## 当前限制与诚实边界

### 已实验验证

- 11 组官方 default/WASM exports。
- runtime/WASM hashes 与 cart/runtime 边界。
- 32 KiB payload 自动提取和受控资源 offsets。
- payload 替换并浏览器运行。
- 公共 runtime + A/B 独立 payload 原型。
- Restart、画面、WebAudio 初始化参数、network cache 行为。
- Shrinko8 独立编译器：11 个受控样本资源/解压代码验证，Celeste 2 独立 payload 浏览器
  启动与 X 输入验证；证据在 `artifacts/independent-payloads/` 和
  `experiments/complex-cart-celeste2/independent-player.json`、
  `experiments/complex-cart-celeste2/independent-browser-verification.json`。
- IDE sprite/map/flags/music/SFX payload editor（含 SFX info）、cart-format offsets、
  `.p8.png` 浏览器 round-trip、service-worker shell 和 release provenance hash checks；
  证据在 `public/cart-format-smoke.html`、`artifacts/browser/ide-resource-sections-verification.json`、
  `artifacts/browser/p8-png-verification.json`、`artifacts/compatibility/`、`artifacts/release/`。
- `Pico8Player` 的宿主 pause/resume 生命周期、音频唤醒请求和 sound toggle 命令；证据在
  `artifacts/browser/player-controls-verification.json`。
- 独立 `__music__` 资源 transport 与官方 runtime `stat(57)` 证据；证据在
  `artifacts/browser/music-resource-verification.json`。
- command-9 格式差分实验：raw `.p8` 与合法 `.p8.png` 均在同一 Module/document 下失败，
  证据在 `artifacts/browser/command-9-format-differential-verification.json`。
- bundled multicart 正向实验：同一 iframe/document/Module 中由 Lua `LOAD()` 从
  `main.p8` 切到 `multicart_load_data.p8`，证据在
  `artifacts/browser/multicart-load-verification.json`。
- EDU 0.2.7 独立媒体 exact corpus：六组 framebuffer oracle（`tline` 锁定 map cell 0
  为空纹理单元；state-reads 锁定 `color/cursor`、资源 getter 及 camera-aware `pget`）均为
  0/16384 mismatch；原生
  22050 Hz signed-int16 PCM 已覆盖 8 波形、pitch/volume/speed 边界、effects 0..7、note
  transition、SFX loop、noise 组合、custom instruments、四声道 soft-clip mix 和 music
  pattern flow，所有已提交比较均为 0 mismatch。证据在 `artifacts/exact-v027/`、
  `tests/test_exact_graphics.py` 和 `tests/test_exact_audio.py`；官方 JS 不进入仓库。

### 高概率但未完全验证

- command 9 的设计目的是加载 dropped `.p8`；静态证据很强，但本次调用没有完成。

### 未解决

- command 9 异步 callback 为什么没有完成；目前已证明这不是 raw `.p8` 与 `.p8.png` 表示
  之间的单一格式问题。
- 宿主侧真正同一运行中 VM 内无页面重建的任意 cart 热切换；当前只支持卡带控制的、预挂载
  命名卡 `LOAD()` 路径。
- 官方 bundled `EXPORT` 已在 SDL dummy headless 配置下成功；无 dummy 时的 AppKit exit 134
  仍是环境复现注意事项，不再是多卡格式的未解决项。
- 其他 PICO-8 版本的 raw/PXA、token-limit 和预处理等价性；v0.2.7 当前样本已逐字节匹配。
- audible audio UI（in-app browser 的 shell context 报 suspended）仍受用户手势策略影响；
  这不再表示纯数据音频缺少官方波形证据。原生 PCM 已有可重复 oracle，未覆盖的是设备播放、
  非 22050 Hz 重采样和跨版本行为。
- 原始 `animated_input` 仍可作为“类型错误”回归样本保留，但动态输入能力已由
  `animated_fixed` 和四个最小对照样本验证通过，见
  `artifacts/browser/input-visual-differential-verification.json`。另外，本机对一个新鲜的
  PICO-8 v0.2.7 导出命令曾观察到退出码 `134` 且 stdout/stderr 为空；这只是当前 CLI
  环境边界，不能当作浏览器 runtime 结论。历史已提交的官方导出仍有正式的 exit-status=0
  记录。
- `.p8` 源码到资源文本的反向序列化、冷启动性能优化和云协作。
- 官方 runtime 的再分发/产品嵌入许可边界；技术可行不等于授权可分发。
