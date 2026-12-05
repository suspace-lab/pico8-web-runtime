# Architecture and boundaries

## Runtime model

The official web export is treated as two versioned assets:

```text
cart source/project
    -> compiler worker
    -> 0x8000-byte cart payload
    -> player VM boundary
    -> shared runtime.js + shared WASM
```

The payload is a complete fixed-size memory image. Resource bytes occupy `0x0000..0x42ff` and
the raw or PXA code block starts at `0x4300`. The player generates only the cart-specific header
and loads the immutable runtime suffix; it must never patch arbitrary runtime offsets.

## Current repository boundaries

- `public/core/project-model.js`: UI/storage-independent project validation, merge rules, and
  archive serialization.
- `public/core/runtime-core.js`: UI-independent compile/run application service; compiler and
  player are injected ports.
- `public/cart-format.js` + `public/cart-source.js`: UI-independent cart/resource primitives;
  fixed-size payload validation, offsets, source parsing, and canonical resource rewrites.
- `public/pico-audio-engine.js` + `public/pico-renderer.js`: deterministic, DOM-independent media
  engines for PCM/WAV and indexed/RGBA/RGB565 output. These are independent implementations,
  not official runtime code; the covered v0.2.7 native-PCM and framebuffer corpora are exact,
  while uncovered behavior remains explicitly unverified.
- `public/pico-scene.js` + `public/pico-renderer-browser.js`: validated declarative scene input
  plus Canvas/ordinary-PNG adapters; Node CLI output additionally covers indexed, RGBA and RGB565.
- `public/p8-png.js`: browser carrier adapter that can embed source label pixels, a renderer
  framebuffer or a declarative scene while preserving all 32 KiB payload bytes. The Python CLI
  also accepts map, scene JSON and captured 128x128 game-frame PNG labels with metadata templates.
- `public/core/resource-workspaces.js`: UI-independent resource grouping and navigation order;
  Audio exposes SFX before Music while semantic resource kinds remain the commit boundary.
- `public/compiler-worker.js` + `public/compiler-client.js`: browser Worker protocol and
  pinned Shrinko8/Pyodide compiler adapter for the core compiler port.
- `public/player-sdk.js` + `public/bootstrap.js`: runtime asset manifest, iframe lifecycle,
  payload injection and structured signals; `Pico8Player` is the browser player adapter.
- `public/ide.html`, `public/ide.js`, `public/ide.css`, `public/resource-workspace.js`,
  `public/project-store.js`: code-first UI bindings, resource-editor interactions, and the
  IndexedDB/localStorage persistence adapter.
- `scripts/`, `exports/`, `artifacts/`, `experiments/`: reproducible investigation evidence and
  release inputs, not application dependencies.

The dependency direction is one-way:

```text
ide.js (UI)
  ├─> core/runtime-core.js ─> core/project-model.js + cart-format.js
  ├─> compiler-client.js (browser compiler adapter)
  ├─> player-sdk.js (browser player adapter)
  └─> project-store.js (browser persistence adapter) ─> core/project-model.js
```

Modules under `public/core/` must not import DOM, Worker, IndexedDB, localStorage, Blob, or File
APIs. `scripts/core_architecture_check.mjs` exercises the core with fake compiler/player adapters
and guards this rule. A later UI can reuse the project/archive model and compile/run workflow by
injecting its own adapters; it does not need to depend on `ide.js` or reproduce its orchestration.

## Compiler protocol

The browser compiler receives:

```ts
type CompileRequest = {
  files: Record<string, Uint8Array>;
  main: string;
  forceCompress?: boolean;
};
```

It returns a validated payload and manifest:

```ts
type CompileResult = {
  payload: Uint8Array; // exactly 32768 bytes
  filename: string;
  manifest: {
    compiler: string;
    compilerVersion: string;
    encoding: "raw" | "pxa";
    decodedCodeSha256: string;
    payloadSha256: string;
  };
};
```

The worker owns its virtual filesystem. Include paths are normalized, rejected if absolute or
escaping the project root, and bounded by file count/size limits. The server prototype may remain
as a reference adapter, but the IDE must not upload source by default.

The current browser implementation is `public/compiler-worker.js` plus
`public/compiler-client.js`. `scripts/build_browser_compiler_assets.py` creates the pinned
`public/compiler/shrinko8-runtime.zip` archive and verifies the same-origin Pyodide 0.26.2
bundle under `public/compiler/pyodide/0.26.2/`; `public/compiler/manifest.json` records hashes
and the MPL-2.0 notice. The archive uses Shrinko8 for cart/resource parsing and
`scripts/official_pxa.py` plus `scripts/official_preprocess.py` for the v0.2.7-exact PXA,
include-separator, and token rules. `public/compiler-smoke.html` is the browser-side complex-cart
smoke test. See `docs/V027-COMPILER-REPRODUCTION.md` for the byte-level contract.

## Player lifecycle

`load(payload)` disposes the previous VM, creates a new isolated runtime instance, and emits
`loading`, `started`, `running`, `log`, `error`, or `disposed` as applicable. `started` is the
bridge-level result of `p8_run_cart()`/`p8_is_running`; `running` is the runtime's own print marker
and is not guaranteed to repeat on every embedded browser VM. `restart()` calls the known reset
path for the current instance. `dispose()` navigates the old iframe to `about:blank`, removes it,
revokes Blob URLs, and detaches listeners. Host-selected payload replacement still uses this fresh
VM boundary.

The current implementation is `public/player-sdk.js`; `public/player-sdk-smoke.html` verifies
load, start, restart, runtime event forwarding, and iframe disposal. The shell adds an instance
query to the dynamically injected `bootstrap.js` so browser caches cannot resurrect an older
bridge while the large runtime/WASM assets remain cacheable.

`Pico8Player.loadCarts()` accepts up to 32 validated 32 KiB blocks and generates the same
multi-cart shape observed in the official export: `_cartname=[...]` plus contiguous `_cartdat`.
`public/multicart-sdk-smoke.html` probes the resulting runtime globals and verifies two blocks
are visible before the first cart starts. `public/multicart-load-smoke.html` adds the positive
runtime check: the first cart's Lua `LOAD("name.p8")` switches to a pre-mounted second cart while
the iframe, document, and Emscripten `Module` remain identical. This is a bundled-cart contract,
not a host-side arbitrary payload hot-switch API; an externally selected new payload still needs
`load()` and a fresh VM.

## Project persistence and archive

The IDE writes named `{files, active, main}` records to IndexedDB store
`pico8-web-runtime.ide/projects`. The legacy default-project localStorage record is migrated on
first read and remains a fallback. Snapshot history is stored separately and bounded per project.
`core/project-model.js` validates names, file counts, UTF-8 source size, and the fixed 32 KiB
payload size. `project-store.js` only adapts that model to IndexedDB/localStorage and browser
`Blob`/`File` APIs while re-exporting its previous public functions. The current archive schema is
`pico8-web-runtime.project` v2; its optional payload is base64 and explicitly payload-only, so an
imported `.p8.png` cannot silently become recoverable Lua source.
`readProjectArchive()` accepts v1 and reports the migration boundary. `mergeProjects()` provides
explicit `rename`, `replace`, and `keep` conflict policies with an audit list of collisions and
renames. `public/ide-persistence-smoke.html` exercises IndexedDB, v1→v2 migration, archive
round-trips, and source merge behavior without invoking the official CLI.

## Resource editor boundary

`cart-format.js` operates on a copied or validated 32 KiB payload. Sprite pixels use packed
nibbles at `0x0000..0x1fff`; map rows 0–31 use `0x2000..0x2fff`, while rows 32–63 intentionally
share the upper half of sprite memory at `0x1000..0x1fff`; flags, music, and SFX (including four
info bytes per sound) use their verified offsets. `cart-source.js` parses and canonically rewrites
resource sections while preserving Lua and unknown sections. The IDE exports the edited raw `.cart`
or a labelled `.p8.png`; `p8-png.js` implements the 160×205 RGBA8 low-bit-lane container used by
the pinned Shrinko8 fixture and keeps the 32 KiB payload lossless beneath the carrier image.

## Compatibility policy

Every runtime asset has a PICO-8 version and SHA-256. Semantic compiler compatibility means:

1. resource bytes match the expected memory map;
2. decoded code matches the expected preprocessed Lua;
3. the versioned runtime runs the payload and the fixture behavior passes.

Byte-identical PXA output remains a separate property and must never be inferred from a successful
run. The current independent compiler has explicit wire-byte evidence for PICO-8 v0.2.7: 11/11
controlled payloads, the complete Celeste 2 payload, and the dedicated PXA boundary/mixed oracles.
That evidence does not automatically extend to another PICO-8 version; a new version begins as
`semantic/unknown-wire` until its golden suite passes.
