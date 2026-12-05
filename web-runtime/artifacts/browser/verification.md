# Browser verification

Date: 2026-07-10 (Asia/Shanghai). Server: `python3 -m http.server 8123 --bind 127.0.0.1`.

## Payload replacement

`experiments/swapped-a-runtime-b-cart/constant_a.js` retained the A export's runtime suffix and
WASM, but its `_cartdat` body has B's SHA-256
`34d7a6e4d4d72a96d7709024bfacdcd292732baaf7f05a8b691535d748599fdc`.
The browser console mounted `constant_a.p8` with content id
`9e0018ed678d4f207cc687a29f25eda6501ea27b`; the independently reconstructed Cart B later mounted
with the same content id. This verifies that the swapped A export ran B's cart body without a
runtime change. Full console records are in the experiment directory.

## Shared-runtime prototype

- Cart A payload: `dc4a058e...` (32,768 bytes); screenshot shows fixed-point display `-7616`.
- Cart B payload: `34d7a6e...` (32,768 bytes); screenshot shows fixed-point display `-1039`.
- The differing displays are the PICO-8 16:16 fixed-point representations of source constants
  123456 and 654321 respectively.
- Runtime log for A: `mount_embedded_cart: a.p8 (77 chars)` followed by
  `run_cart current_filename: a.p8`.
- Runtime log for B: `mount_embedded_cart: b.p8 (77 chars)` followed by
  `run_cart current_filename: b.p8`.
- B audio initialization reported WebAudio sample rate 48000 and buffer size 1024. The in-app
  browser reported its shell AudioContext as suspended, so audible output was not asserted.
- Restart stayed on `?cart=b` and produced a second `run_cart current_filename: b.p8` line.
- Network evidence shows A/B select different `.cart` files while `runtime.js` and `empty.wasm`
  use the same URLs and returned 304 on the cached B run.

Screenshots:

- `artifacts/screenshots/final-shared-runtime-cart-a.png`
- `artifacts/screenshots/final-shared-runtime-cart-b.png`
- `artifacts/screenshots/final-shared-runtime-cart-a-render.png` (true PNG conversion)
- `artifacts/screenshots/final-shared-runtime-cart-b-render.png` (true PNG conversion)
- `artifacts/screenshots/final-shared-runtime-cart-b-restart-render.png`

Logs:

- `artifacts/browser/prototype-cart-a.log`
- `artifacts/browser/prototype-cart-b.log`
- `artifacts/browser/prototype-cart-b-restart.log` (two `run_cart` lines around Restart)
- `artifacts/browser/prototype-network.log`
