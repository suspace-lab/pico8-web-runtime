---
name: pico8-web-runtime
description: Use when developing or reviewing this repository's PICO-8 web compiler, shared official-export runtime, cart payload format, browser player, or Web IDE. It enforces evidence-backed compatibility tests, version pinning, safe cart handling, and explicit separation between semantic compatibility and byte-identical official export behavior.
---

# PICO-8 Web Runtime

Use this skill for changes to the compiler, payload format, browser player, Web IDE, or
compatibility fixtures in this repository.

## Non-negotiable constraints

- Do not invoke or redistribute an unlicensed PICO-8 installation. The independent compiler
  path must use the pinned MIT Shrinko8 source and must report `official_cli_invoked: false`.
- Treat the official runtime as versioned data. Record PICO-8 version, JS/WASM hashes, and the
  source export in a manifest; never assume a runtime update is compatible without rerunning
  the golden suite.
- Keep semantic compatibility and official byte identity separate. A payload is acceptable for
  the no-CLI path when resources and decoded code match and the official runtime runs it; do not
  label a different PXA bitstream byte-exact.
- A cart is untrusted input. Keep include paths inside a project root, enforce size limits, and
  never interpolate an unsanitized filename into generated JavaScript.
- Direct resource editing must use `public/cart-format.js`'s explicit offsets and fixed-size
  validation. Distinguish payload-level `.cart` edits from source-level `.p8` export; never claim
  that a raw-memory mutation was round-tripped back into Lua/resource text.
- `.p8.png` is a payload container, not a source archive: use `public/p8-png.js` and
  `scripts/p8_png_check.py` to validate the pinned 160×205 RGBA8 low-bit-lane format. It can
  round-trip 0x8000 payload bytes, but it cannot recover `.p8` source text or the PNG label/trailer.
- IDE project persistence uses `public/project-store.js`: IndexedDB is canonical, the legacy
  localStorage key is migration/fallback only, and `*.p8proj.json` is a bounded source archive
  with an optional payload-only base64 cart. It is not a ZIP or a source-recovery format.
- The supported host switching model is dispose/recreate VM while reusing cached runtime assets.
  A separately verified bundled-cart path may pre-mount up to 32 named carts and let cart Lua call
  `LOAD("name.p8")` inside the same VM; this is not a host-side arbitrary-payload API.
- The command-9 negative gate covers two representations: a raw `.p8` source and a valid
  `.p8.png` passed through the official `p8_drop_file` handler. Do not reinterpret the visible
  `loading url_str` log as a successful load without a new `run_cart/current_filename` record.
- The browser compiler defaults to the checked-in Pyodide 0.26.2 bundle under
  `public/compiler/pyodide/0.26.2/`. Keep its per-file hash inventory and MPL-2.0 notice in
  `public/compiler/manifest.json`; `?pyodide=cdn` is an explicit fallback, never the default.

## Change workflow

1. Read `docs/ARCHITECTURE.md` and `FINDINGS.md` before changing format or runtime code.
2. Add or update a fixture under `samples/` or `external-carts/`; include provenance and license
   information for external carts.
3. Run `./scripts/run_no_cli_all.sh`. If the official exporter is available, also run
   `./scripts/run_all.sh` and regenerate the runtime manifest. The latter includes the
   real bundled `EXPORT` gate in `scripts/export_multicart_load.sh`; on macOS headless
   sessions preserve the SDL dummy environment recorded by that script.
4. For browser changes, serve over HTTP and exercise the real page. Capture console/network
   evidence under `artifacts/browser/`; do not infer browser success from a Python unit test.
5. Run `python3 scripts/build_compatibility_report.py` for compiler/fixture changes and
   `python3 scripts/build_release.py` when runtime, manifest, or offline-shell files change.
   Browser compiler changes must also prove the local Pyodide path in a real browser, not only
   the CDN fallback.
   For startup/performance changes, run `public/compiler-performance-smoke.html` and label
   cache-warm and network-cold measurements separately.
6. Update `FINDINGS.md` for research conclusions and `docs/` for product/API behavior.
7. Make a focused Git commit with the test command and compatibility scope in the message.

## Compatibility gates

- Payload size must be exactly `0x8000` bytes; resource bytes occupy `0x0000..0x42ff` and code
  begins at `0x4300`.
- Decode the resulting raw/PXA code block and compare its bytes to the expected preprocessed Lua.
- When changing raw/PXA selection, run `scripts/summarize_pxa_boundary.py` for official evidence
  and `scripts/sweep_pxa_boundary.py` for the independent heuristic; never label the latter an
  official threshold.
- For a runtime change, compare the WASM hash and canonical runtime hash before and after, then
  run at least one visual/input fixture and one complex multi-file cart.
- For a player change, verify `load`, `restart`, `dispose`, input bridge, console errors, and
  audio initialization. If lifecycle controls change, run `public/player-controls-smoke.html`:
  host pause/resume must be distinguished from the asynchronously reported PICO-8 state, and
  WebAudio must be reported as browser-policy dependent. Recreating the VM is expected; in-VM
  hot switching is not required.
- For input changes, run `raw_input.p8`, `raw_input_update.p8`, and `raw_input_draw_if.p8`.
  The latter two are passing host-setButtons contracts (`btn(1)` sampled in `_update` and in a
  semantically valid `_draw` branch). The first is intentionally a type-coercion diagnostic:
  `btn(1)` returns a boolean and must not be passed directly to numeric `cls`. Record browser
  evidence rather than treating a changed `pico8_buttons[0]` global as proof of Lua behavior.
- For animated input regressions, also run the differential fixtures `frame_counter.p8`,
  `animated_simple.p8`, `animated_modulo.p8`, `animated_printh.p8`, and `animated_fixed.p8`.
  A failure limited to `animated_input.p8` is most likely the intentional boolean-to-string
  concatenation trap (`"right "..btn(1)`); the `tostr(btn(1))` control must be green before
  blaming the runtime or input transport.
- For save changes, run `public/save-persistence-smoke.html` with a clean cartdata key and record
  the first VM's `SAVE_VALUE:0`/`SAVE_SET:42` plus the second VM's `SAVE_VALUE:42` from the iframe
  shell log. For audio, run `public/audio-gesture-smoke.html`; treat `AudioContext.state` as
  browser-policy dependent even when the SDK invokes the shell wake-up path synchronously from
  a user gesture. For music/resource changes, run `public/music-resource-smoke.html` in a local
  development server and require both the expected `peek(0x3100..0x3103)` bytes and
  `stat(57)=true`; this is a resource-transport gate, not an audible-waveform or official-PXA
  byte-identity gate.
- For project archive changes, run `public/ide-persistence-smoke.html`; require current-schema
  v2 round-trip, explicit v1 migration evidence, and all intentional merge policies. A merge must
  return an audit list of collisions/renames; never silently overwrite conflicting source files.
- For player switching changes, run `public/hot-switch-reset-smoke.html` as a negative guard. It
  must show the same-iframe `_cartdat/_cartname` + `Module.pico8Reset()` attempt does not observe
  the replacement cart, while the fresh-iframe control does. Do not turn this unsupported path
  into a production dependency without new runtime-version evidence.
  Also run `public/multicart-load-smoke.html` when changing multicart transport; it must report
  `same_document=true`, `same_module=true`, and a second `run_cart current_filename` for the
  pre-mounted filename. Keep this positive bundled-Lua path separate from the command-9 negative
  gate.

## Where to look

- Compiler: `scripts/compile_p8.py`, `third_party/shrinko8/`
- Browser compiler prototype: `scripts/pico8_compile_server.py`, `public/compiler.html`
- Browser compiler Worker: `public/compiler-worker.js`, `public/compiler-client.js`,
  `public/compiler-performance-smoke.html`, `scripts/build_browser_compiler_assets.py`,
  `scripts/fetch_pyodide_assets.py`
- Player API: `public/player-sdk.js`, `docs/PLAYER_API.md`, `public/bootstrap.js`,
  `public/runtime/`, `public/carts/`
- Music/resource browser gate: `public/music-resource-smoke.html`,
  `artifacts/browser/music-resource-verification.json`, `samples/music_resource.p8`
- Same-VM hot-switch boundary: `public/hot-switch-reset-smoke.html`,
  `artifacts/browser/hot-switch-reset-verification.json`
- Bundled multicart LOAD boundary: `public/multicart-load-smoke.html`,
  `artifacts/browser/multicart-load-verification.json`,
  `artifacts/browser/multicart-load-official-verification.json`,
  `samples/multicart_load_main.p8`, `samples/multicart_load_data.p8`
- Official bundled export/runtime comparison: `scripts/export_multicart_load.sh`,
  `scripts/compare_multicart_runtime.py`,
  `artifacts/multicart-load-runtime-comparison.{json,md}`
- IDE persistence/archive: `public/project-store.js`, `public/ide-persistence-smoke.html`,
  `docs/IDE.md`
- Archive compatibility API: `mergeProjects()` in `public/project-store.js`; schema notes and
  migration evidence are in `docs/ARCHITECTURE.md` and `artifacts/browser/ide-persistence-verification.json`
- Evidence and limitations: `FINDINGS.md`, `artifacts/`, `experiments/`
- PXA boundary evidence: `scripts/summarize_pxa_boundary.py`, `scripts/sweep_pxa_boundary.py`,
  `artifacts/pxa-boundary*.{json,md}`
- Product decisions and requirement audit: `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`,
  `docs/COMPLETION-AUDIT.md`
