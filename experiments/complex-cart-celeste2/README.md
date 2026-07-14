# Complex external-cart verification: Celeste Classic 2

Date: 2026-07-11. Source and provenance are recorded in
`../../external-carts/celeste2/SOURCE.md`.

## Input

- Project: <https://github.com/ExOK/Celeste2>
- Pinned commit: `f3820ba29c04e63813815c898dac60b18a3a8bd5`
- Selected upstream file: `celeste2.p8`, described upstream as the final published cart
- Original `.p8`: 26,938 bytes, SHA-256
  `35b39f1b7ac84acc1cbda7b6892adf7cbfeba5b8642fa9deb135057515df449a`
- Seven `#include` Lua files: 45,685 bytes combined
- Export fixture change: one zero `__label__` row appended; code/resources unchanged

The inspected upstream revision has no clear top-level license file. This fixture is retained only
for local compatibility research; no redistribution/product-use conclusion is made.

## Official export and extraction

`scripts/export_complex_cart.sh` called the local licensed PICO-8 v0.2.7 CLI. Exit status was 0;
the exact command/stdout/stderr are under `export/`.

- Export HTML: 42,744 bytes, SHA-256
  `18db8a40925e60c198aafdf61229ff19a3849fb124db6cfd4685b843a371d96f`
- Export JS: 340,039 bytes, SHA-256
  `357173c698e938f6f736a45370b086833d5b00237f1db7123002f9b269eb65e8`
- Export WASM: 729,399 bytes, SHA-256
  `bcaf84b38af47bf0a32e02f8455714a2ce6b0868d2c3c1be0ecf2a15512ab92b`
- Extracted payload: 32,768 bytes, SHA-256
  `31cca2b11a656630960bd72d3de73a10b1cad217061dd3b833aa42de10d97d03`
- PXA block: 12,324 bytes
- Decoded Lua after official `#include` expansion: 45,733 bytes, SHA-256
  `264adcac68e2e706b04f3f1e751d1a28e91068d3412f12be11eb231ecf53d5ba`
- Decoder operations: 3,276 move-to-front literals and 3,999 back-references

`tests/test_complex_cart.py` independently expands the seven downloaded include files using the
separator behavior observed from the official exporter and confirms all 45,733 decoded bytes are
identical. It also verifies the complex export's WASM against the shared WASM.

The export's WASM is byte-identical to the existing public shared WASM. After normalizing only
`wasmBinaryFile`, its JS runtime suffix is byte-identical to `public/runtime/runtime.js`.

## Browser result

The player under `player/` fetches only this cart's 32 KiB payload plus the already existing
shared runtime/WASM URLs. Browser verification succeeded:

- `mount_embedded_cart: celeste2-web.p8 (45733 chars)`
- `run_cart current_filename: celeste2-web.p8`
- Celeste 2 title screen rendered
- A visible `PICO-8 X` test control held official `pico8_buttons[0]` bit `0x20` for 250 ms
- The title accepted input and transitioned into the first level scene
- WebAudio initialized at 48,000 Hz with a 1,024-frame buffer
- No cart/runtime exception was observed; Emscripten reported a non-fatal concurrent `syncfs`
  warning

Evidence:

- `browser-player.log`
- `browser-console.json`
- `browser-verification.json`
- `../../artifacts/screenshots/complex-cart-celeste2-title.jpg`
- `../../artifacts/screenshots/complex-cart-celeste2-level.jpg`
- `experiment.json`

Network observations from the first verified run:

```text
GET /experiments/complex-cart-celeste2/player/                     200
GET /experiments/complex-cart-celeste2/player/bootstrap.js         200
GET /experiments/complex-cart-celeste2/celeste2.cart               200
GET /public/runtime/runtime.js                                     304
GET /public/runtime/empty.wasm                                     304
```

This is a successful complex-cart test of page/VM reinitialization with shared runtime files. It
does not change the still-open question of same-VM hot switching.

## Reproduce

```bash
./scripts/run_complex_cart_experiment.sh
python3 -m http.server 8123 --bind 127.0.0.1
```

Open:

```text
http://127.0.0.1:8123/experiments/complex-cart-celeste2/player/
```
