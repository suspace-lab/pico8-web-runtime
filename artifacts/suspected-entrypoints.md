# Suspected and verified runtime entrypoints

Offsets are zero-based byte offsets. `public/runtime/runtime.js` begins at the original export's
`var Module=` boundary, so its offsets are relative to the extracted cart-independent suffix.

## Named WASM exports

Node's native `WebAssembly.Module.exports()` reports 34 exports. They are generic Emscripten
runtime functions (`_main`, `_malloc`, `_free`, `_memcpy`, `_memset`, stack helpers, dynCall
thunks, mixer callback, environment/time functions). There is no named `load_cart`, `load`,
`reset_vm`, `restart`, or equivalent. See `wasm-exports.txt` and `wasm-imports.txt`.

## JavaScript APIs

| Interface | Offset / evidence | Status |
|---|---|---|
| `preRun()` / `postRun()` | runtime JS `0x134b3` / `0x136bc` | Standard Emscripten lifecycle queues; not cart loaders. |
| `Module.pico8Reset()` | runtime JS 83,590; assigns `codo_command=1` at 83,619 | Dynamically verified. Restart did not navigate; `artifacts/browser/prototype-cart-b-restart.log` has two B `run_cart` lines. |
| `Module.ccall` | runtime JS 238,874 | Present and public; only generic named WASM exports are callable. |
| `Module.callMain` | runtime JS 239,738 | Standard Emscripten startup; not a cart hot-loader. |
| `Module.onRuntimeInitialized` | runtime JS `0x3abf1` | Optional standard host callback invoked immediately before `callMain`. |
| `Module.FS_createDataFile` | runtime JS 65,389 / 230,608 / 239,128 | Standard Emscripten FS construction. Runtime embeds `data.pod`; no cart is exposed as a normal standalone FS file at startup. |
| `_cartdat` startup reader | runtime JS `0x1453d`–`0x145fe` | Reads `length/32768`, sequential bytes, and `_cartname`; startup stream only. `_cdpos` is initialized once and only incremented in JS. |

`cwrap` is absent; `ccall` is present.

## Dropped-cart command 9

The official HTML shell declares `p8_dropped_cart` and `p8_dropped_cart_name` (current generated
shell offsets 8,778 onward). Its FileReader paths set `codo_command = 9` at offsets 9,518 and
9,834. Runtime JS at 87,019 / 87,240 copies these strings into WASM memory. WASM strings include:

- `dropped.p8`
- `loaded cartridge (%d chars)`
- `could not load: future version`
- `could not load: code size > 64k`

This is strong static evidence for an internal dynamic loader. Two browser attempts passed an
official FileReader-shaped data URL and a same-origin HTTP URL, and neither completed. The saved
HTTP console reaches `loading url_str: ...`; reset still ran `empty.p8`. The data-URL attempt has
a screenshot and operation notes but no complete saved runtime console, so no exact final-log
claim is made for that attempt. Command 9 is therefore not claimed as a working public API in
this environment. Evidence is under `experiments/hot-load-command-9/`.

## Practical startup interface used by the prototype

The verified prototype does not call an undocumented WASM load function. It recreates the page/
VM, defines the same `_cartname`/`_cartdat` header as the exporter, fetches the single common
runtime suffix, combines both into one in-memory classic-script Blob, and starts the official
shell. This preserves the exporter's single-script binding behavior while keeping stored/network
runtime assets cart-independent.
