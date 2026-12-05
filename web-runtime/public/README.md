# Shared-runtime payload player

Serve the repository root over HTTP, then open `/public/`:

```bash
python3 -m http.server 8123 --bind 127.0.0.1
```

The working prototype uses VM/page reinitialization while keeping cart data separate:

- `runtime/runtime.js` is the cart-independent suffix extracted at `var Module=` from one
  official PICO-8 v0.2.7 WASM export.
- `runtime/empty.wasm` is the one shared official WASM companion.
- `carts/a.cart` and `carts/b.cart` are only 32 KiB `_cartdat` payload blocks.
- `bootstrap.js` installs the selected payload before loading the common runtime.
- Load Cart A/B changes only the query string and recreates the page/VM; runtime URLs do not
  change and are browser-cacheable.

After choosing a cart, click the official triangular play icon. Restart uses
`Module.pico8Reset()` without reloading the page.

For the code-first editor, serve the same root and open `/public/ide.html`. It keeps `.p8`
source in localStorage, compiles it in `compiler-worker.js` without the official CLI, and feeds
the resulting payload to `player-sdk.js`. The IDE uses a fresh iframe for each Run and reuses the
same runtime URLs. See `../docs/IDE.md` for the lifecycle and current compatibility limits.

The Cart resources panel edits packed sprite pixels, map cells, flags, music cells, and SFX notes
plus the four SFX info bytes after compilation. It can export the resulting fixed-size `.cart` or
the payload-only 160×205 `.p8.png` container. These are payload-level edits; Export `.p8` remains
source-only, and importing `.p8.png` cannot recover Lua source text. `ide.html` registers
`service-worker.js`, which caches the same-origin player/compiler shell for repeat offline use.
Build a verified static copy with `python3 scripts/build_release.py`.

Embed the lifecycle API directly with `import { Pico8Player } from "./player-sdk.js"`; the API
supports `load`, `loadCarts`, `start`, `restart`, host `pause`/`resume`, `resumeAudio`,
`toggleSound`, `setButtons`, `dispose`, plus structured lifecycle/runtime events. Same-VM
arbitrary host-selected cart switching is intentionally not promised. If `loadCarts()` pre-mounts
named carts, the cart itself can call Lua `LOAD("name.p8")` inside the same VM; the positive
verification is `../artifacts/browser/multicart-load-verification.json`. Audio still follows
browser user-gesture policy; see `../artifacts/browser/player-controls-verification.json`.

The default host model is runtime-file reuse with VM reinitialization. The bundled Lua `LOAD()`
path is the explicit same-VM exception; failed command-9 and reset-overwrite experiments are
preserved under `experiments/`.

`player.html` is an unreferenced shell retained from the failed iframe variant; the selected
prototype entry point is only `index.html`.

From the repository root, run `./scripts/build_prototype.py` after re-exporting samples to refresh
the derived assets and `manifest.json`.
