# No-CLI compatibility matrix

Compiler: `pinned Shrinko8` at `5bf57274b35f0533413cd03b12204c8765d14372`; `official_cli_invoked: false`.

| Fixture | Payload | Encoding | Resource match | Decoded code | Wire exact |
|---|---:|---|---|---|---|
| `empty` | 32768 | `raw` | yes | yes | yes |
| `constant_a` | 32768 | `raw` | yes | yes | yes |
| `constant_b` | 32768 | `raw` | yes | yes | yes |
| `sprite_a` | 32768 | `pxa` | yes | yes | no |
| `sprite_b` | 32768 | `pxa` | yes | yes | no |
| `map_a` | 32768 | `raw` | yes | yes | yes |
| `map_b` | 32768 | `raw` | yes | yes | yes |
| `sfx_a` | 32768 | `pxa` | yes | yes | yes |
| `sfx_b` | 32768 | `pxa` | yes | yes | yes |
| `length_short` | 32768 | `raw` | yes | yes | yes |
| `length_long` | 32768 | `pxa` | yes | yes | no |
| `runtime_smoke` | 32768 | `pxa` | pending | pending | pending |
| `celeste2` | 32768 | `pxa` | pending | yes | pending |

## Feature gates

- **gfx_and_sprite_nibbles**: covered by sprite_a/sprite_b
- **map_lower_32_rows**: covered by map_a/map_b
- **flags_and_labels**: label section present in all controlled carts; resource bytes inspected
- **sfx**: covered by sfx_a/sfx_b
- **music**: not yet backed by an official golden fixture
- **includes**: Celeste 2 include expansion compiles and runs semantically
- **token_and_code_length**: covered by length_short/length_long; PXA boundary remains heuristic
- **input_audio_save**: host-setButtons input and cartdata persistence pass; audible WebAudio remains browser-policy dependent; see artifacts/browser/input-visual-differential-verification.json, artifacts/browser/save-persistence-verification.json, and artifacts/browser/audio-gesture-verification.json
- **multicart**: two fixed blocks packed and visible through loadCarts()

## Limitations

- Official PXA byte identity is not promised; decoded Lua and resource equality are the semantic gates.
- Music and audible WebAudio still need deterministic golden fixtures across runtime versions; input and cartdata persistence are covered by browser evidence but not yet version-swept.
