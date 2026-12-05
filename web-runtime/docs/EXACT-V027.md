# PICO-8 EDU 0.2.7 exact-match track

本项目保留现有纯数据架构和公开接口，但不再把当前独立算法视作必须兼容的行为。图形与音频
实现将依据固定版本的外部 oracle 逐项替换，目标分别是 128×128 framebuffer 逐像素一致和
22050 Hz signed int16 PCM 逐 sample 一致。

## Pinned oracle

- Target: PICO-8 EDU 0.2.7
- URL: `https://www.pico-8-edu.com/play/pico8_edu_0207.js`
- Size: `2,002,331` bytes
- SHA-256: `e657e14c1cda226bf1c9875981170eb79551f141f428c6fc12d06b9b2a69442c`
- Browser shell SHA-256: `3bc719939554b03bc6640c32c9dbaa77df1dbbf301f943efdf74120f4e3450ae`

官方 runtime 不进入源码、fixture 或 release。开发者自行取得文件后必须先验证：

```bash
python3 scripts/verify_edu_oracle.py /external/path/pico8_edu_0207.js
```

版本、hash、必要导出和验收口径记录在
`artifacts/exact-v027/oracle-manifest.json`。任何不同 hash 都是另一个 oracle，不得混入
0.2.7 的 exact 结论。

## Evidence rules

1. oracle cart 只使用本项目编写的最小测试代码和资源。
2. 仓库只保存测试输入、捕获结果及 hash，不保存官方 runtime。
3. framebuffer 比较先把官方 RGB 输出无损映射为 palette index；非 palette RGB 立即报错。
4. audio 在 runtime 的原生 `mix_0` 边界捕获 22050 Hz signed int16，不以浏览器重采样结果验收。
5. 只有被 oracle fixture 覆盖且 equality 为真的行为可标为 exact；其余行为标为 unverified。

## Implementation order

先建立图形命令的单项和组合 corpus，修正 `pico-renderer.js`；图形闭环后，以同样方式覆盖
waveform、pitch、effect、loop、custom instrument 和 music flow，修正
`pico-audio-engine.js`。DOM、Canvas、WebAudio 与文件 IO 仍保持在适配层之外。

## Current verified coverage

图形 exact corpus 现有 12 份已闭环 fixture：primitives、boundaries、resources、font、tline、
state-reads、resource-boundaries、geometry-extremes、p8scii、p8scii-controls、print-effects 和
custom-font。它们覆盖 `cls`、`pset`、
`line`、`rect`、`rectfill`、`circ`、`circfill`、`oval`、`ovalfill`、`camera`、`clip` 和
`fillp`、`tline`、`color`、`cursor`、`pget`、`sget`、`mget` 和 `fget`，并加入多方向斜线、
小半径、奇偶长宽、反向端点和负坐标 clip。12 份比较结果均为
`0 / 16384` pixels mismatch。资源 fixture 还覆盖 `spr`、`sspr` 的 16.16 定点缩放/翻转、`map`、
`pal` 和 `palt`；证据位于：

- `artifacts/exact-v027/oracles/graphics-primitives.json`
- `artifacts/exact-v027/graphics-primitives-comparison.json`
- `artifacts/exact-v027/oracles/graphics-boundaries.json`
- `artifacts/exact-v027/graphics-boundaries-comparison.json`
- `artifacts/exact-v027/oracles/graphics-resources.json`
- `artifacts/exact-v027/graphics-resources-comparison.json`
- `artifacts/exact-v027/oracles/graphics-font.json`
- `artifacts/exact-v027/graphics-font-comparison.json`
- `artifacts/exact-v027/oracles/graphics-tline.json`
- `artifacts/exact-v027/graphics-tline-comparison.json`
- `artifacts/exact-v027/oracles/graphics-state-reads.json`
- `artifacts/exact-v027/graphics-state-reads-comparison.json`

`graphics-tline` 覆盖默认和显式 map 步进、水平/竖直/双向斜线、反向端点、透明、camera 与
clip。该 fixture 还锁定一个重要边界：map cell `0` 是空纹理单元，即使 sprite 0 自身含有
不透明像素。该结论不外推到 fixture 未覆盖的 map 越界、极端 fixed-point 步进或 palette 状态。

`graphics-state-reads` 覆盖 `color`/`cursor` 对默认绘图参数和 print cursor 的影响，以及
`pset→pget`、`sset→sget`、`mset→mget`、`fset→fget` 的可观察读回。它确认 v0.2.7 的
`pget(x,y)` 会应用当前 camera，而不是直接读取绝对 framebuffer 坐标。资源 getter 的越界、
无效 flag 编号和更多 camera/clip 组合仍未覆盖。

字体 fixture 覆盖 ASCII `32..126` 与 P8SCII `128..255` 全部可打印字符。控制 fixture 覆盖
终止、重复、前景/背景、水平/垂直/二维移动、退格、tab、newline、carriage return、decorate、
home/jump。effects fixture 覆盖 wide/tall/stripe/pinball/invert/border/solid/underline、尺寸、wrap、
raw/hex inline 8×8 字符及模式关闭；custom-font 覆盖属性、glyph、偏移和宽度/y 调整。

这个结论只适用于 fixture 已覆盖的输入，不代表所有数值组合或未记录的异步 P8SCII 命令都 exact。
音频控制码 `chr(7)`、逐字符 delay/frame-skip 和 raw memory-write 命令不属于静态 framebuffer
比较面，仍标为 unverified。

离线回归（不需要官方 runtime）：

```bash
python3 -m unittest -v tests.test_exact_graphics
```

## Audio convergence status

音频 oracle 已覆盖 8 种内置波形的单音 SFX。捕获结果确认：原生输出为 22050 Hz signed
int16；每个 speed 单位占 183 个样本；首次发声前有捕获层的 184 样本静音；单音主体结束后有
64 样本 transition tail。实现新增 `int16Samples` 作为无歧义的精确比较接口，同时继续提供原有
Float32 `samples` 给播放器和 WAV 适配层。

内置波形 `0..7`（triangle、tilted saw、saw、square、pulse、organ、noise、phaser）的 4096-frame corpus
已经逐样本一致，包含整数相位、单音主体、64-sample 起落 transition 与最终静音；八组输出的
SHA-256 与 oracle 相同。这个 exact 结论只覆盖 fixture 中的 pitch 24、volume 7、speed 12
单音。另一个 square fixture（pitch 60、volume 5、speed 12）也已逐样本一致，用来验证官方
“先量化音级基准，再按八度整数移位”的 phase increment，而不是只拟合一个频率。

`audio-boundaries` 进一步覆盖 pitch `0/12/35/36/47/48/59/63`、volume `1..7`、speed
`1..63`，8 组 4096-frame 比较全部为 0 mismatch。固定版本捕获的 13 项音级插值表为
`523,554,587,622,659,698,740,784,831,880,932,984,1046`，SFX master volume 为
`192/256`；它们保存在 oracle 元数据并由离线测试校验。

noise 使用每 183 样本重建参数块、共享 PRNG、额外 64-sample 旧状态分支的块级状态机；phaser
使用两路整数 triangle 和略微错开的 phase increment。两者的完整捕获也都是 0 mismatch。

`audio-transitions` 覆盖连续同音、pitch/instrument/volume 切换、effects `0..7` 以及
`loopStart/loopEnd` 回跳。10 组 4096-frame 比较全部为 0 mismatch。实现以 183-sample 参数块
为单位更新 fixed-point pitch/volume，并在每块前 64 样本把旧参数分支与新参数分支做整数
crossfade；loop 在 `loopEnd` 立即返回 `loopStart`，不会先播放到 note 31。

`audio-custom` 的 instrument 8/9 分别引用带 loop 的多波形内层 SFX 和非 loop 内层 SFX，两组
均为 0 mismatch。custom instrument 在每个 183-sample 块解析内层 note，把内层
pitch/instrument/volume/effect 合成为外层 fixed-point 参数，而不是逐采样递归渲染。

`audio-music` 的四声道 pattern 和 `audio-music-flow` 的跨 pattern loop 也均为 0 mismatch。
`audio-music-noise` 与 `audio-music-mixed` 进一步覆盖 noise、custom instrument 和普通波形的
组合。混音使用官方 16-leaf 二叉树布局（四个 music channel 位于 leaves `0/2/4/6`）逐层
求和与 soft-clip，最后统一施加 master gain；长 oracle
按不超过 4096 frames 的块捕获，避免超过官方单次混音缓冲区。

`audio-noise-transitions` 还覆盖 noise 的 vibrato、fade、note 切换与 loop 组合，完整捕获为
0 mismatch。`audio-music-multinoise` 验证多个 noise voice 按合成器遍历顺序共享 PRNG；
`audio-music-stop` 验证 stop flow flag，二者也为 0 mismatch。

嵌套 custom fixture 已锁定 0.2.7 行为：第二层 custom 标志不会再递归打开 SFX，而以低三位
波形号进入 oscillator。`music()` mask 证据确认 mask 只保留物理通道，不删 pattern 声部；fade
的固定快照和逐 183-sample block 动态增益序列均为 0 mismatch，增益在 voice 音量定点量化前
施加。11025/44100/48000 Hz AudioContext 证据的 `_mix_0` hash 完全相同，说明官方 exact 边界
始终是 22050 Hz；本项目的非原生输出因此明确标为确定性 linear-resample adapter，而不是冒充
官方逐样本 exact。

```bash
python3 -m unittest -v tests.test_exact_audio
```

重新捕获（需要仓库外的固定 runtime 和固定网页 shell）：

```bash
NODE_PATH=/path/to/node_modules node scripts/capture_edu_graphics_oracle.mjs \
  --oracle /external/pico8_edu_0207.js --shell /external/pico8-edu-home.html \
  --cart artifacts/exact-v027/fixtures/graphics-primitives.p8 \
  --output artifacts/exact-v027/oracles/graphics-primitives.json
```
