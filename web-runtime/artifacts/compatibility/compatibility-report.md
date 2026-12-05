# No-CLI compatibility matrix

Compiler: `Shrinko8 reader + Lexaloffle PXA port` at `5bf57274b35f0533413cd03b12204c8765d14372`; `official_cli_invoked: false`.

| Fixture | Payload | Encoding | Resource match | Decoded code | Wire exact |
|---|---:|---|---|---|---|
| `empty` | 32768 | `raw` | yes | yes | yes |
| `constant_a` | 32768 | `raw` | yes | yes | yes |
| `constant_b` | 32768 | `raw` | yes | yes | yes |
| `sprite_a` | 32768 | `pxa` | yes | yes | yes |
| `sprite_b` | 32768 | `pxa` | yes | yes | yes |
| `map_a` | 32768 | `raw` | yes | yes | yes |
| `map_b` | 32768 | `raw` | yes | yes | yes |
| `sfx_a` | 32768 | `pxa` | yes | yes | yes |
| `sfx_b` | 32768 | `pxa` | yes | yes | yes |
| `length_short` | 32768 | `raw` | yes | yes | yes |
| `length_long` | 32768 | `pxa` | yes | yes | yes |
| `runtime_smoke` | 32768 | `pxa` | pending | pending | pending |
| `music_resource` | 32768 | `pxa` | pending | pending | pending |
| `celeste2` | 32768 | `pxa` | yes | yes | yes |

## Feature gates

- **gfx_and_sprite_nibbles**: covered by sprite_a/sprite_b
- **map_lower_32_rows**: covered by map_a/map_b
- **flags_and_labels**: label section present in all controlled carts; resource bytes inspected
- **sfx**: covered by sfx_a/sfx_b
- **music**: music_resource compiles and runs through the official runtime with payload-byte and stat(57) log evidence; official exporter golden payload remains unavailable
- **includes**: Celeste 2 include expansion and complete v0.2.7 payload are byte-exact
- **token_and_code_length**: v0.2.7 free-token and adjacent unary-number rules implemented; 8192-token diagnostics emitted
- **input_audio_save**: host-setButtons input and cartdata persistence pass; audible WebAudio remains browser-policy dependent; see artifacts/browser/input-visual-differential-verification.json, artifacts/browser/save-persistence-verification.json, and artifacts/browser/audio-gesture-verification.json
- **multicart**: two fixed blocks packed and visible through loadCarts()

## Limitations

- PXA wire identity is locked to the tested PICO-8 v0.2.7 oracle; other PICO-8 versions require new golden tests.
- Music resource transport is covered by the v0.2.7 semantic fixture; official exporter music/PXA golden bytes, audible waveform assertions, and cross-runtime-version sweeps remain pending.
