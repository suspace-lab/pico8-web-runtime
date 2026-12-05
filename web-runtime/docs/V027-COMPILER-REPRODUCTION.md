# PICO-8 v0.2.7 compiler and `SAVE @URL` reproduction

本文描述仓库对 PICO-8 v0.2.7 `.p8 → 32 KiB payload → SAVE @URL` 链路的精确复刻。
它是维护规范，不是对其他 PICO-8 版本的兼容承诺。

## 1. 已达到的结果

- 11/11 个受控官方 payload 完整逐字节一致。
- Celeste Classic 2 的预处理 Lua 为 45,733 bytes，完整 payload SHA-256 为
  `31cca2b11a656630960bd72d3de73a10b1cad217061dd3b833aa42de10d97d03`，均与官方一致。
- 30 个 76..90-byte 官方边界 cart 和额外 mixed oracle 的 PXA stream 逐字节一致。
- `SAVE @URL` 的 code Base64、sprite RLE、空 sprite 省略和 2039 字符限制已实现并回环验证。
- 浏览器编译器使用相同 Python 模块，不调用官方 CLI。

实现入口：

- `scripts/compile_p8.py`
- `scripts/official_pxa.py`
- `scripts/official_preprocess.py`
- `scripts/save_url.py`
- `scripts/decompress_cart_code.py`

## 2. 版本与证据边界

官方 oracle：

- PICO-8：`0.2.7`
- 本机 binary SHA-256：
  `e7e93cf1e5da31e4fd82eff9ac0d1eb75c49d50bf8a0ed31c4c13b7f2bc92819`
- 独立 reader/tokenizer 基线：Shrinko8 commit
  `5bf57274b35f0533413cd03b12204c8765d14372`
- PXA 正向算法来源：Lexaloffle 发布的 MIT `pxa_compress_snippets.c`；许可证和来源记录在
  `third_party/lexaloffle-pxa/`。

官方二进制只作为本地 oracle 和静态证据，不进入浏览器编译器归档，也不由本仓库重新分发。

## 3. 编译流水线

```text
.p8 files
  │
  ├─ Shrinko8: section/resource parsing, include mapping, P8SCII encoding
  ├─ official_preprocess.py: v0.2.7 include separators + token count
  ├─ Shrinko8 ROM writer: project resource bytes only
  ├─ official_pxa.py: v0.2.7 PXA candidate
  ├─ select PXA when pxa_size <= raw_size
  └─ resource bytes + selected code + zero padding = 0x8000 payload
```

固定内存边界：

| 区域 | 偏移 | 大小/说明 |
| --- | --- | --- |
| GFX | `0x0000` | `0x2000` bytes，两个 4-bit pixel/byte |
| Map | `0x2000` | `0x1000` bytes；上半 map 与 GFX 共享内存 |
| Flags | `0x3000` | `0x0100` bytes |
| Music | `0x3100` | `0x0100` bytes |
| SFX | `0x3200` | 到 `0x42ff` |
| Code | `0x4300` | raw 或 PXA stream |
| Payload | `0x0000..0x7fff` | 固定 `0x8000` / 32,768 bytes |

### 编译命令

```bash
python3 scripts/compile_p8.py samples/sine_oscilloscope.p8 \
  -o /tmp/sine.cart \
  --manifest /tmp/sine.json
```

manifest 必须至少检查：

- `payload_size == 32768`
- `official_cli_invoked == false`
- `tokens.lexer_errors == []`
- `tokens.within_limit == true`
- `selection.official_pxa_wire_identity == true`
- 解码后的 code SHA 和预期一致

## 4. `#include` 与 token 规则

Shrinko8 负责递归 include 和 source mapping。`official_preprocess.py` 根据 mapping 恢复
v0.2.7 的字节级换行行为：

1. 保留被 include 文件自身的末尾 LF/CRLF 状态；
2. 返回父文件时加入官方 separator；
3. 在 Celeste 2 的 8 文件项目上得到官方 45,733-byte 展开结果。

PICO-8 v0.2.7 不计入 token 总数的值为：

```text
,  .  :  ;  ::  )  ]  }  end  local  EOF
```

紧贴数字且位于允许表达式上下文的 `-` 或 `~` 也不额外计数。因此 `a=-1` 的 token 数与
`a=1` 相同，而 `a=- 1` 多一个。实现仍使用 Shrinko8 的 PICO-8 lexer 识别字符串、数字、
identifier 和方言运算符，再独立执行 v0.2.7 计数规则。

限制为 8192 tokens。当前 Celeste 2 结果为 8177。

## 5. PXA stream

PXA block 从 code offset 开始：

```text
00 70 78 61 | decoded_length_be16 | encoded_length_be16 | bitstream...
\0  p  x  a
```

bitstream 为 LSB-first，包含：

- move-to-front literal；
- literal/raw block；
- 可重叠 back-reference；
- 依 offset 范围变化的 reference 编码。

`scripts/decompress_cart_code.py` 同时支持 raw、legacy `:c:\0` 和 PXA，用于所有生成后的
独立解码校验。

## 6. 官方 PXA compressor 的关键规则

`compress_official_pxa()` 实现的关键点如下：

1. 三字节 hash：

   ```text
   (7*b0 + 1503*b1 + 51717*b2) & 4095
   ```

2. 每个 hash bucket 按源码位置升序保存候选；只搜索最大 offset 32767。
3. 允许 match 与当前输出重叠。
4. match score 为 `length * 256 / encoded_bit_cost`；同 score 保留最早候选。
5. 当前 match score 小于 128 时查看后 1、2 个位置；未来 score 大于当前的 `6/5` 时跳过
   当前 match。
6. literal 使用真实 MTF bit cost，而不是固定字节成本。
7. 每累计至少 32 个完成输出字节或到达 EOF 时比较当前压缩段与 raw 源段。
8. raw 改写会恢复 bitwriter 与 MTF snapshot；第一段比较包含 3-byte margin。

这些细节解释了为什么兼容解压器很容易写，而官方压缩 bitstream 的逐字节复现不能只靠
“找最长重复串”。

## 7. raw/PXA 选择不是固定阈值

最终规则是：

```python
use_pxa = force_compress or len(pxa_candidate) <= len(raw_code)
```

证据：

- 76..85 bytes 的 `repeat` family 全部选择 PXA；同长度 `cycle` family 选择 raw。
- 因此同一长度可以得到两种结果，排除固定 80-byte threshold。
- `cycle-86` 的 PXA 与 raw 都是 86 bytes，官方选择 PXA，证明 tie 使用 `<=`。

不要再用 source length 猜测 encoding；必须先生成官方算法的 PXA candidate，再比较长度。

## 8. `SAVE @URL`

URL 前缀：

```text
https://pico-8-edu.com/?c=
```

### `c` 参数

`c` 只包含 payload code area 中实际选中的 raw/PXA stream，不包含整个 32 KiB payload。
Base64 字母表是：

```text
ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-
```

它对应 URL-safe 的 `_`、`-` 替换，并保留 RFC 4648 `=` padding。

### `g` 参数

`g` 读取 `0x0000..0x1fff` 的 packed GFX，解包为 128×128、行优先的 4-bit pixels：

- 找到最后一个非零 pixel，省略后续全零区域；
- 空 GFX 完全省略 `&g=`；
- run 长度最大 67；
- 长度 1..3 使用一个字符：`((count-1)<<4) | color`；
- 长度 4..67 使用两个字符：先写 `0x30 | color`，再写 `count-4`；
- 两个值都映射到上述 64 字符表。

其他资源（map、flags、music、SFX）不进入 URL。

### 长度限制

完整可见 URL 必须不超过 2039 字符。官方 UI 的 `/2040 chars` 包含字符串终止边界；实现
按 `_save_cart_to_url` 的 `strlen <= 0x7f7` 拒绝超长结果。

生成命令：

```bash
python3 scripts/save_url.py samples/sine_oscilloscope.p8
```

不传 `--payload` 时使用临时文件并自动清理。传入 `--payload path.cart` 可保留中间 payload。

容量示例：

| Cart | URL 字符数 | 结果 |
| --- | ---: | --- |
| `sine_oscilloscope.p8` | 418 | 可用 |
| Celeste 2 | 24,793 | 超过 2039，不能使用官方 URL 形式 |

## 9. 验证与 oracle 操作

### 日常无 CLI 回归

```bash
./scripts/run_no_cli_all.sh
```

当前基线包括 47 个 Python tests、JS checks、11/11 官方 payload、Celeste 2、PXA 对照、
multicart、`.p8.png` 语义检查、浏览器编译器归档和 release provenance。

### 只验证编译器与 URL

```bash
python3 -m unittest -v \
  tests.test_compile_p8 \
  tests.test_official_pxa \
  tests.test_official_preprocess \
  tests.test_save_url
```

### 重新生成报告

```bash
python3 scripts/verify_independent_compiler.py
python3 scripts/build_compatibility_report.py
python3 scripts/compare_pxa.py \
  --pair length_long \
  artifacts/payloads/length_long-cart-payload.bin \
  artifacts/independent-payloads/length_long.cart \
  --json /tmp/pxa.json --markdown /tmp/pxa.md
python3 scripts/summarize_pxa_boundary.py \
  --json artifacts/pxa-boundary.json \
  --markdown artifacts/pxa-boundary.md
```

### 采集新的官方边界 oracle

只有用户明确要求、机器上存在正版 PICO-8 且需要验证新版本时，才运行：

```bash
python3 scripts/capture_official_pxa_boundary.py --help
```

采集结果必须记录版本、binary SHA、输入源码 SHA、ROM SHA、encoding 和长度。不要覆盖旧版本
oracle；使用新的版本目录。

## 10. 维护规则

- 修改 PXA、预处理或 tokenizer 后，先独立解码，再比较 wire bytes，最后跑复杂 cart。
- 报告必须区分 `semantic match` 与 `wire-byte exact`；v0.2.7 当前 oracle 可以标记 exact，
  新版本未验证前只能标记 unknown。
- 不要把 Shrinko8 自带 `.p8.png` 的合法但不同 PXA stream 当成失败；容器测试应比较资源和
  解码代码，官方 v0.2.7 oracle 才比较完整 payload。
- 更新浏览器编译模块后重建 `public/compiler/shrinko8-runtime.zip` 和 manifest。
- 改变公开 cart 后同步更新 `public/manifest.json` 的 hash，再运行 release checks。
- 不提交或分发本机 PICO-8 executable、`pico8.dat` 或未经授权的官方 runtime。

## 11. 当前未承诺范围

- PICO-8 v0.2.7 以外版本的 bitstream/token/preprocess 一致性。
- 所有极端 include 组合、CRLF 和正好 8192/8193 token 的官方动态金样。
- 官方 runtime、品牌和资源的公开再分发权。
- 宿主侧任意 payload 的同 VM 热切换。
- WebAudio 在所有浏览器中的可听波形一致性。
