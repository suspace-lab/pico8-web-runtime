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

This is runtime-file reuse with VM reinitialization, not an in-VM hot switch. Failed in-VM and
iframe experiments are preserved under `experiments/`.

`player.html` is an unreferenced shell retained from the failed iframe variant; the selected
prototype entry point is only `index.html`.

From the repository root, run `./scripts/build_prototype.py` after re-exporting samples to refresh
the derived assets and `manifest.json`.
