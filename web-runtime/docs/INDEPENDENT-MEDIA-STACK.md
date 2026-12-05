# Independent PICO media stack

本文描述建立在 PICO-8 cart 资源格式之上的三个独立模块：确定性音频合成器、128×128 软件
渲染器和带可见 label 的 `.p8.png` 生成器。产品运行时不调用、嵌入或分发官方 runtime；
开发阶段使用固定 hash 的外部 EDU 0.2.7 作为 versioned oracle，对已覆盖输入进行 PCM/pixel
逐项验收。详细证据边界见 [EXACT-V027.md](EXACT-V027.md)。

公开 API 依据 [PICO-8 Manual](https://www.lexaloffle.com/dl/docs/pico-8_manual.html) 中的
SFX/Music、绘图和 cart 说明；实现仍是纯数据模块，官方文件只用于仓库外的 oracle 捕获。

## Architecture

```text
32 KiB cart payload
  ├─ SFX/Music bytes ─> pico-audio-engine.js ─> int16 + Float32 PCM ─> WebAudio / WAV
  ├─ GFX/Map/Flags + scene ─> pico-renderer.js ─> indexed / RGBA / PNG / RGB565
  └─ payload + scene/game-frame label ─────────> p8-png.js / p8_png.py ─> .p8.png
```

所有核心模块都是纯数据变换。浏览器设备、Canvas、AudioContext 和文件下载只位于适配层。

## 1. Deterministic audio engine

实现：`public/pico-audio-engine.js`

### Input and output

- 输入：固定 32 KiB payload、SFX/music index、sample rate、可选 loop/seed。
- 输出：`{int16Samples: Int16Array, samples: Float32Array, sampleRate, duration, timeline}`。
- WAV：`encodeWav()` 输出 mono 16-bit PCM RIFF/WAVE。
- 同一 payload、index、sample rate 和 seed 必须产生逐 sample 相同的结果。

### Supported resource semantics

- 64 SFX、每个 32 notes。
- pitch、16 种 instrument 编号、volume、effect、speed、loop start/end。
- `loopStart > 0 && loopEnd == 0` 作为显式 note length。
- 四声道 music pattern，以及 begin-loop、end-loop、stop flow flags 驱动的完整 song sequence。
- 8 个 built-in waveform：triangle、tilted saw、saw、square、pulse、organ、noise、phaser。
- effects：slide、vibrato、drop、fade in、fade out、fast/slow arpeggio。
- custom SFX instruments 8..15，以 183-sample 参数块解析内层 SFX。
- 确定性 noise，不使用 `Math.random()`。

原生 22050 Hz 的已覆盖 corpus 已与 EDU 0.2.7 signed-int16 PCM sample-exact：8 种内置波形、
pitch/volume/speed 边界、effects 0..7、连续 note、SFX loop、custom instruments、noise 组合、
四声道 mix 和 pattern flow。未覆盖组合仍标为 `unverified`，不得由这些 fixture 外推。

### Browser preview

`public/resource-audio-preview.js` 只负责把纯 PCM 放入 AudioBuffer。编辑器试听和离线 WAV
现在使用同一个合成结果，不再分别维护 OscillatorNode automation 和离线算法。

### CLI WAV export

```bash
node scripts/render_pico_audio.mjs path/to/cart.bin --sfx 0 -o /tmp/sfx.wav
node scripts/render_pico_audio.mjs path/to/cart.bin --music 0 -o /tmp/music.wav \
  --sample-rate 44100
node scripts/render_pico_audio.mjs path/to/cart.bin --song 0 -o /tmp/song.wav \
  --flow-loops 1 --pattern-limit 128
```

输入必须是 32 KiB payload；`.p8` 先使用 `scripts/compile_p8.py` 编译。

### Validation

```bash
node scripts/resource_audio_preview_check.mjs
python3 -m unittest -v tests.test_exact_audio
```

前者覆盖公开 API、seed 确定性和 WAV；后者逐份重放已提交 oracle 并要求 PCM hash 相等。

## 2. Software renderer

实现：`public/pico-renderer.js`

`PicoRenderer` 持有：

- 128×128 indexed framebuffer；
- cart resource payload；
- camera 和 clip rectangle；
- draw palette 与 transparency table；
- 4×4 fill pattern；
- cursor/pen state。

### Drawing surface

- pixels：`pset`、`pget`、`cls`
- primitives：`line`、`rect`、`rectfill`、`circ`、`circfill`、`oval`、`ovalfill`
- resources：`spr`、`sspr`、`map`、`tline`
- state：`camera`、`clip`、`pal`、`palt`、`fillp`
- text：ASCII + P8SCII 128..255、控制码/effects 与 custom font（覆盖内 exact）
- output：indexed `framebuffer()` 和 RGBA `rgba()`
- embedded output：little/big-endian RGB565 `rgb565()`
- resource API：`sget/sset`、`mget/mset`、`fget/fset`

渲染核心不依赖 DOM、Canvas 或官方 runtime，可在 Node、Worker、浏览器和嵌入式移植中
使用。`public/pico-renderer-browser.js` 是单独的 Canvas/普通 PNG 适配层。

`public/pico-scene.js` 提供受限的 declarative scene：`blank`、`gfx`、`map` preset，绘图命令
列表，以及 `plain/card/frame` 模板和 title/author decoration。同一份 JSON 可以在浏览器、CLI
和 `.p8.png` 生成器中使用，不执行任意 JavaScript。

CLI 可直接生成普通 PNG、indexed framebuffer、RGBA 或 ESP32 常用的 RGB565：

```bash
node scripts/render_pico_scene.mjs cart.bin --preset gfx -o frame.png
node scripts/render_pico_scene.mjs cart.bin --scene samples/media-label-scene.json -o frame.idx
node scripts/render_pico_scene.mjs cart.bin --preset map -o frame.rgb565
```

已提交的 12 组 EDU 0.2.7 graphics corpus 均为 `0 / 16384` pixel mismatch，包含资源/几何
边界、完整可打印 P8SCII、控制码、print effects 和 custom font。`tline` 的已验证范围包括
默认/显式纹理步进、水平/竖直/斜向和反向端点、
透明、camera 与 clip，并确认 map cell 0 始终为空纹理单元。state-reads corpus 覆盖
`color`、`cursor` 与 `pget/sget/mget/fget` 的写入—读回链，并确认 `pget` 应用 camera。

Declarative scene 的参数可以使用只读白名单 `pget/sget/mget/fget` 及条件表达式，把读取结果
继续送入绘图命令。表达式解释器仍是纯数据、无 DOM 且不能执行任意 JavaScript。

### Validation

```bash
node scripts/pico_renderer_check.mjs
node scripts/pico_scene_check.mjs
python3 -m unittest -v tests.test_exact_graphics
```

覆盖 camera、clip、palette/transparency、图元、sprite flip/scale、map layer、text、fill
pattern、RGBA 和固定 framebuffer hash。

## 3. Complete `.p8.png` generation

浏览器实现：`public/p8-png.js`

- `encodeP8PngPixels()` / `decodeP8PngPixels()`：纯 RGBA/payload 转换。
- `rendererLabel()`：接受 128×128 `PicoRenderer` framebuffer。
- `encodeRendererP8Png()`：把 renderer 输出作为可见 label，再把 payload 嵌入 RGBA 低两位。
- `encodeP8Png()` / `decodeP8Png()`：Canvas/Blob 适配器。

CLI 实现：`scripts/p8_png.py`

```bash
python3 scripts/p8_png.py game.p8 -o game.p8.png --manifest game.p8.png.json
python3 scripts/p8_png.py game.p8 -o sprites.p8.png --label-from-gfx
python3 scripts/p8_png.py game.p8 -o map.p8.png --label-from-map --template frame
python3 scripts/p8_png.py game.p8 -o scene.p8.png --label-scene samples/media-label-scene.json
python3 scripts/p8_png.py game.p8 -o frame.p8.png --label-image frame.png --template card \
  --title "MY GAME" --author "AUTHOR"
python3 scripts/p8_png.py game.cart -o plain.p8.png --no-label
```

CLI 使用标准库生成 RGBA8 PNG，支持：

- 编译 `.p8` 后读取其 `__label__`；
- 使用完整 128×128 GFX sheet 作为 label；
- 软件渲染器生成的 map 或 declarative scene 作为 label；
- 已捕获的 128×128 RGBA8 游戏帧 PNG 作为 label，并量化到 16 色 palette；
- `plain`、`card`、`frame` 模板以及 title/author 排版；
- 无 label carrier；
- 输出 payload/PNG hashes 和 provenance manifest；
- 写出后立即重新解码并要求完整 32 KiB byte equality。

这里的“完整”表示可见 carrier + lossless payload + PNG 文件生成，不表示复刻官方默认边框
美术或 PNG 压缩字节流。PNG 文件的压缩方式可以不同，只要解码后的 carrier 与 payload 正确。

### Validation

```bash
node scripts/p8_png_encode_check.mjs
python3 -m unittest -v tests.test_p8_png_encoder
```

## 4. Interactive demonstration

通过 HTTP 打开 `public/media-lab.html`。页面完全不加载官方 runtime，现场构造一份资源
payload，并展示：

- 合成 PCM 的波形图与 WebAudio 播放；
- WAV 下载；
- renderer 生成的 128×128 label；
- 普通 frame PNG 与 RGB565 下载；
- 携带该 label 的 `.p8.png` 下载。

```bash
python3 -m http.server 8130 --bind 127.0.0.1
# http://127.0.0.1:8130/public/media-lab.html
```

## 5. Product boundary and next extensions

当前三个模块已经构成独立媒体栈，但不是完整 Lua runtime。后续扩展可以直接建立在这些 API
上：

- 音频：连续任意时刻的 runtime fade 调度、浏览器设备重采样质量矩阵和 streaming renderer。
- 图形：异步 P8SCII delay/audio/frame-skip、raw memory-write 命令和运行时 command recording。
- `.p8.png`：更多 carrier 美术主题和直接接收未来 runtime 的自动截图回调。
- IDE：WAV 导出按钮、renderer label composer、无需启动 VM 的静态 preview。

这些扩展继续遵守纯数据架构、固定版本 oracle、最小自建 cart 和覆盖内才可声明 exact 的规则。
