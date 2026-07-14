# Code-first browser IDE

`public/ide.html` is the first end-to-end editor slice. It deliberately uses a native
`textarea` so the product boundary can be tested without committing to CodeMirror/Monaco.

## Data flow

```text
textarea + localStorage
        │
        ▼
BrowserCompiler → Worker → Pyodide 0.26.2 → Shrinko8 compiler
        │  32 KiB Uint8Array
        ▼
Pico8Player.load() → fresh iframe VM → shared public/runtime/*.js + *.wasm
```

The compiler request contains a project file map and a main filename. The worker rejects
unsafe paths and size overages, returns a manifest with `official_cli_invoked: false`, and
never writes source back to the repository. The editor stores source files under the browser
key `pico8-web-runtime.ide.project.v1`; use Export `.p8` for a portable plain-text file.
After compiling, the Cart resources panel can inspect/edit packed sprite pixels, map cells, flags,
music cells, SFX notes, and the four SFX info bytes using the verified raw-memory offsets. Export
`.cart` preserves the complete 32 KiB payload, including direct resource edits; those edits are not
reverse-written into Lua, `__gfx__`, `__map__`, or other source sections. Export/import `.p8.png`
uses `public/p8-png.js` and preserves payload bits only; source text is not recoverable.

## Run locally

```bash
python3 -m http.server 8126 --bind 127.0.0.1
open http://127.0.0.1:8126/public/ide.html
```

Click Compile, then Run from the same user gesture when audio is needed. Run always replaces
the previous iframe; this is the supported switch boundary. `started` means the shell's
`p8_run_cart()` call returned with `p8_is_running` true. `running` means the runtime print
callback reported `run_cart current_filename`; the two signals are intentionally separate
because the second fresh VM did not always repeat the print callback in the embedded browser.

## Current scope

- included source files are compiled through the worker and `#include` paths are handled by
  the same Shrinko8 compiler used by the batch tests;
- local project persistence, file selection, import/export, compile diagnostics and runtime log
  are implemented;
- sprite/map/flags/music/SFX resource editing is present, including SFX info bytes; `.p8.png`
  payload import/export is present and has both Python and browser round-trip checks;
- the PWA service worker caches the same-origin player/compiler shell and Shrinko8 archive. Pyodide
  itself is still a CDN dependency on the first compiler start, so this is offline-capable after
  those CDN assets are cached, not a fully self-contained air-gapped compiler;
- shareable archives, collaboration and a native Tauri shell remain deferred;
- official byte-for-byte PXA compatibility is not promised. Use the official CLI fallback when
  that exactness is a product requirement.
