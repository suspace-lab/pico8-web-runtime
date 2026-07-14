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
- sprite/map/SFX/music editors, `.p8.png` import, offline Pyodide bundling and collaboration
  are deferred to later milestones;
- official byte-for-byte PXA compatibility is not promised. Use the official CLI fallback when
  that exactness is a product requirement.
