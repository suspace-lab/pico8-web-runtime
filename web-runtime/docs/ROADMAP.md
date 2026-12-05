# Product roadmap

## Android commercial track

The paid Android creator-companion direction, including the FAKE-08 runtime migration,
touch-first editor scope, implementation phases, validation gates, and Google Play release
criteria, is specified in the separate
[`android-app` implementation plan](../../android-app/docs/IMPLEMENTATION-PLAN.md).
The official-runtime work below remains research and browser compatibility evidence; official
runtime assets are not part of the planned distributable Android application.

## Product definition

The target is a local-first PICO-8 web IDE and player that can compile text carts in the
browser without the official CLI, run them using one cached versioned web runtime, and later
edit the cartridge's code and assets. The first product does not promise a new PICO-8 VM and
does not require host-side arbitrary same-VM hot switching; pre-mounted bundled carts may use
the official Lua `LOAD()` path.

## Current baseline

- Official PICO-8 v0.2.7 JS/WASM runtime and 32 KiB payload boundary are experimentally verified.
- Shrinko8-backed Python compiler produces runnable payloads without the official CLI.
- A local HTTP compiler prototype, a pure-browser Worker compiler and a two-cart shared-runtime
  player exist. Bundled multicart `LOAD()` has also been verified inside one iframe/Module; host
  selected payload replacement still uses a fresh VM.
- Git history, a versioned runtime manifest, a public Player API and a code-first IDE prototype
  are now present; package/CI hardening remains product work.

## Milestones and exit criteria

### M0 — Engineering foundation

Git history, repository license/third-party notices, reproducible no-CLI/build-release commands,
an offline service-worker shell, a release provenance manifest, and a versioned runtime manifest.
Research exports remain immutable evidence; product code currently lives under `public/` while
the package split is intentionally deferred until the APIs stabilize. Static release builds are
now followed by `scripts/check_release.py`, which rechecks copied file hashes, 32 KiB carts,
no-CLI provenance, and service-worker precache markers.

### M1 — Pure-browser compiler (complete prototype)

Run the pinned Shrinko8 compiler in a Web Worker through Pyodide. Accept a project file tree,
resolve safe `#include` paths, return a 32 KiB `Uint8Array`, and expose source diagnostics. The
worker must work without the Python HTTP service after its assets have been cached.

Gate: compile the controlled samples and Celeste 2 in the browser, with no official CLI call,
using the same-origin Pyodide bundle, and run the resulting cart in the player. Evidence:
`artifacts/browser/no-cli-compiler-pyodide-verification.json`,
`artifacts/browser/no-cli-compiler-celeste2-api-verification.json`, and the pinned file inventory
in `public/compiler/manifest.json`.

### M2 — Player SDK (complete prototype)

Replace the page-specific bootstrap with a lifecycle API: `load`, `restart`, `pause`, `dispose`,
button injection, volume control, and structured runtime/error events. Use a disposable iframe or
equivalent VM boundary and reuse the same runtime/WASM URLs.

Gate: repeated load/dispose cycles, Restart, multicart transport, bundled Lua `LOAD()` and
complex-cart execution pass. The positive same-VM evidence is
`artifacts/browser/multicart-load-verification.json`; arbitrary host payload replacement remains
outside the SDK contract.
Input delivery and audible audio remain explicit compatibility gates; the SDK now exposes
pause/resume, audio wake-up and the official sound toggle, while browser policy still applies.
The pause smoke is green through the host-loop fallback; the PICO-8 state field remained false in
that run because the runtime reports it asynchronously. See
`artifacts/browser/input-audio-persistence-verification.json`.
The lifecycle control follow-up is recorded in `artifacts/browser/player-controls-verification.json`.
The minimal input controls now pass when `btn(1)` is sampled from `_update` and from a semantic
`_draw` branch; see `artifacts/browser/input-visual-update-verification.json` and
`artifacts/browser/input-visual-draw-if-verification.json`. The raw `cls(btn(1))` probe is kept
only as a Lua type-coercion diagnostic.
The follow-up differential matrix proves that modulo arithmetic, `rectfill`, `printh`, and the
same animation loop all pass; `animated_input` alone failed because it concatenated the boolean
returned by `btn(1)` directly into a string. The typed fix using `tostr(btn(1))` is green in
`artifacts/browser/input-visual-differential-verification.json`.
The dedicated `save_persistence_fresh.p8` fixture also proves `cartdata()/dset()/dget()` across
two disposable iframe VMs: the first VM logs `SAVE_VALUE:0` and `SAVE_SET:42`, while the second
logs `SAVE_VALUE:42`. Evidence is in `artifacts/browser/save-persistence-verification.json`.

### M3 — Compatibility suite

Expand fixtures beyond the 11 synthetic carts and Celeste 2. Cover every cart section, includes,
PICO-8 characters, token/code limits, multicart loading, save data, SFX/music, and runtime input.
When PICO-8 is present, generate golden payloads locally; CI validates committed fixtures and
semantic decode results.

Current browser evidence covers host-setButtons input, `cartdata()` persistence, and an independent
`__music__` resource fixture that reaches the official runtime and reports `stat(57)=true` for v0.2.7;
audible WebAudio remains policy-dependent and the new music fixture still lacks an official exporter
golden payload.
Gate: every supported PICO-8/runtime version has a manifest and a repeatable compatibility report.

### M4 — Code-first IDE (product iteration complete)

Add a file tree, editor, local project storage, worker compile, diagnostics, run/restart controls,
runtime log, and import/export of `.p8` projects. The first slice is in `public/ide.html`; it uses
a native textarea. IndexedDB persistence, localStorage migration/fallback, and a bounded JSON
`*.p8proj.json` archive (source files plus optional payload-only cart) are now implemented.
The native editor now adds line numbers and syntax overlay, search/replace, goto-line, indentation,
API help, debounced persistence, approximate token/character/UTF-8 limits, automatic compilation,
clickable diagnostics, and stale-result rejection. The project model supports multiple named
projects, templates, folder paths, separate active/main files, snapshots and restore.
Template definitions and detached project creation now live in the DOM-free
`public/core/project-templates.js`; the Code toolbar exposes the selected template's purpose and
file list before the explicit create action, without changing the current project.

The browser worker now serializes compile requests and clears its Pyodide workspace before each
request, so an omitted `#include` cannot resolve against a previous project's stale file. The
state-isolation smoke also compiles an include, deliberately omits it, recovers, and sends two
concurrent requests; evidence is `artifacts/browser/compiler-state-verification.json`.

Gate: compile and one-click Run have passed in `artifacts/browser/ide-verification.json`; IndexedDB
read/write and JSON archive round-trip have passed in `artifacts/browser/ide-persistence-verification.json`.
Include projects are represented by the multi-file template; compiler-side request isolation and
the editor revision boundary are covered. A future CodeMirror/Monaco migration is optional rather
than required for this milestone.

### M5 — Asset editors and distribution (product iteration complete)

Sprite/map/flags/music/SFX/label editing, semantic SFX fields, music flags, sprite transforms and
animation preview, map offsets, source-section writeback, payload-level `.cart` export,
labelled `.p8.png` import/export, PWA shell caching, a static release copier, runtime
provenance checks, and a self-contained Pyodide 0.26.2 bundle are now present. Archive v1→v2
migration and explicit source-file merge policies are also implemented and browser-tested. The
resource navigation is grouped into Graphics (Sprite/Label), Map, Flags, and Audio (SFX/Music),
while the six semantic resource kinds remain the transaction and source-writeback boundary. The
next slices are regression hardening, network-cold performance measurement on target devices, and
optional Tauri packaging. The cache-warm baseline is recorded in
`artifacts/browser/no-cli-compiler-performance-verification.json`.

## Next iteration plan (excluding product differentiation)

1. **P0 reliability:** automate the IDE compile → asset edit → source writeback → recompile → run
   path, project snapshot/rename migration, and labelled PNG round-trip in the browser suite.
2. **P0 compatibility:** expand official-golden fixtures for music/SFX/flags/map overlap and PICO-8
   character/token-limit diagnostics; keep runtime-version results in the compatibility report.
3. **P1 performance:** measure network-cold Pyodide startup and first compile on desktop/mobile,
   add progress timing in the UI, and define a bundle/latency budget before considering a new
   compiler implementation.
4. **P1 accessibility and mobile:** keyboard-only editor/resource workflows, canvas alternatives,
   touch hit-target QA, focus states, contrast, and screen-reader labels.
5. **P1 release readiness:** clarify official-runtime redistribution permission, complete release
   provenance checks for the new IDE modules, and run offline/PWA update tests.

## Explicitly deferred

- Host-side same-VM arbitrary cart hot switching through undocumented command 9. Bundled carts
  controlled by Lua `LOAD()` are supported only when their names and payloads were pre-mounted;
  see `artifacts/browser/multicart-load-verification.json`.
- The command-9 format differential is now a recorded negative gate: both raw `.p8` and a valid
  `.p8.png` reached the official drop bridge but failed to report a new cart in v0.2.7. Keep this
  as a diagnostic experiment, not a product dependency.
- A direct same-iframe probe also overwrote `_cartdat/_cartname` and called the exposed
  `Module.pico8Reset()`: the iframe stayed identical but the original cart ran again, while a
  fresh-iframe control ran the replacement cart. Evidence:
  `artifacts/browser/hot-switch-reset-verification.json`.
- Official PXA bitstream reproduction unless a real compatibility failure requires it.
- A TypeScript/Rust compiler rewrite before Pyodide startup and bundle size are measured.
- A cloud collaboration backend before the local-first editor and project model are stable.

## Decision checkpoints

After M1, measure cold-start latency and bundle size. Keep Pyodide if startup is acceptable; only
then evaluate a TypeScript/WASM port. After M3, decide whether the official runtime can be shipped
as a versioned export asset for the intended distribution model; obtain written confirmation from
Lexaloffle before using PICO-8 branding for a separate software product.
