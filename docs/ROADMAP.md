# Product roadmap

## Product definition

The target is a local-first PICO-8 web IDE and player that can compile text carts in the
browser without the official CLI, run them using one cached versioned web runtime, and later
edit the cartridge's code and assets. The first product does not promise a new PICO-8 VM and
does not require same-VM hot switching.

## Current baseline

- Official PICO-8 v0.2.7 JS/WASM runtime and 32 KiB payload boundary are experimentally verified.
- Shrinko8-backed Python compiler produces runnable payloads without the official CLI.
- A local HTTP compiler prototype and a two-cart shared-runtime player exist.
- The repository was research-first; Git, package management, CI, and a public Player API are
  still to be added.

## Milestones and exit criteria

### M0 — Engineering foundation

Git history, repository license/third-party notices, a reproducible build command, CI, and a
versioned runtime manifest. Research exports remain immutable evidence; product code lives under
`apps/` and `packages/`.

### M1 — Pure-browser compiler

Run the pinned Shrinko8 compiler in a Web Worker through Pyodide. Accept a project file tree,
resolve safe `#include` paths, return a 32 KiB `Uint8Array`, and expose source diagnostics. The
worker must work without the Python HTTP service after its assets have been cached.

Gate: compile the controlled samples and Celeste 2 in the browser, with no official CLI call,
and run the resulting cart in the player.

### M2 — Player SDK

Replace the page-specific bootstrap with a lifecycle API: `load`, `restart`, `pause`, `dispose`,
button injection, volume control, and structured runtime/error events. Use a disposable iframe or
equivalent VM boundary and reuse the same runtime/WASM URLs.

Gate: repeated load/dispose cycles, keyboard/gamepad/touch input, audio-context initialization,
Restart, and the complex-cart browser fixture all pass without uncaught errors.

### M3 — Compatibility suite

Expand fixtures beyond the 11 synthetic carts and Celeste 2. Cover every cart section, includes,
PICO-8 characters, token/code limits, multicart loading, save data, SFX/music, and runtime input.
When PICO-8 is present, generate golden payloads locally; CI validates committed fixtures and
semantic decode results.

Gate: every supported PICO-8/runtime version has a manifest and a repeatable compatibility report.

### M4 — Code-first IDE

Add a file tree, CodeMirror/Monaco editor, IndexedDB project storage, debounced worker compile,
diagnostics, run/restart controls, runtime log, and import/export of `.p8` projects. Add token,
character, and compressed-size indicators.

Gate: close/reopen retains the project, includes compile correctly, and one-click Run starts a
fresh VM using the shared runtime.

### M5 — Asset editors and distribution

Add sprite/palette/flag editing, then map editing, then SFX/music editing. Add `.p8.png` support,
PWA/offline packaging, optional Tauri packaging, shareable project archives, and documented
runtime provenance/licensing.

## Explicitly deferred

- Same-VM arbitrary cart hot switching through undocumented command 9.
- Official PXA bitstream reproduction unless a real compatibility failure requires it.
- A TypeScript/Rust compiler rewrite before Pyodide startup and bundle size are measured.
- A cloud collaboration backend before the local-first editor and project model are stable.

## Decision checkpoints

After M1, measure cold-start latency and bundle size. Keep Pyodide if startup is acceptable; only
then evaluate a TypeScript/WASM port. After M3, decide whether the official runtime can be shipped
as a versioned export asset for the intended distribution model; obtain written confirmation from
Lexaloffle before using PICO-8 branding for a separate software product.
