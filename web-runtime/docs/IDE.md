# Code-first browser IDE

`public/ide.html` is the first end-to-end editor slice. It deliberately uses a native
`textarea` so the product boundary can be tested without committing to CodeMirror/Monaco.

## Data flow

```text
textarea + IndexedDB (localStorage migration/fallback)
        │
        ▼
Pico8RuntimeCore → BrowserCompiler → Worker → Pyodide 0.26.2 → Shrinko8 compiler
        │  32 KiB Uint8Array
        ▼
Pico8Player.load() → fresh iframe VM → shared public/runtime/*.js + *.wasm
```

The compiler request contains a project file map and a main filename. The worker rejects
unsafe paths and size overages, returns a manifest with `official_cli_invoked: false`, and
never writes source back to the repository. The editor stores named local projects in the
`pico8-web-runtime.ide` IndexedDB database under `projects`; the legacy
`pico8-web-runtime.ide.project.v1` localStorage record is a migration/fallback path. Use Export
project for a portable `*.p8proj.json` archive. This is an explicit JSON schema
(`pico8-web-runtime.project` v2): it carries source files and, when available, one optional
32 KiB payload as base64. v1 archives remain importable and are reported as migrated to the
current model. Import mode can replace the current project, merge with incoming-wins or
current-wins semantics, or rename conflicting files as `*.imported.p8`. It is not a `.p8`,
`.p8.png`, ZIP, or a source-recovery mechanism.
`public/core/project-model.js` enforces bounded filenames/files and owns the portable archive
contract. `public/project-store.js` is the browser persistence adapter and uses localStorage when
IndexedDB is unavailable. Compile/run orchestration lives in `public/core/runtime-core.js`; the IDE
injects `BrowserCompiler` and `Pico8Player`, so a later UI can reuse the workflow without importing
the current DOM controller. `public/core/project-templates.js` owns the reusable template catalog,
metadata, and detached project factories; the IDE only renders that model and requests persistence.
Projects have separate active and main files, safe folder paths, templates, rename/duplicate/delete,
manual snapshots, bounded automatic snapshots, and restore-before-overwrite safety snapshots.
The top-level `Code / Resources / Run` switch keeps source editing, cartridge resources, and the
player in separate workspaces. Resources are parsed directly from the main `.p8`, so Sprite, Map,
Flags, Music, SFX, and Label remain editable before the first compile. The Resources workspace
exposes four top-level workspaces: Graphics groups Sprite and Label, Map and Flags remain direct,
and Audio presents SFX before Music. Graphics and Audio use compact secondary switches and remember the
last editor used in each group. The resource workspace uses
PICO-8-aware controls, pointer interpolation, and a bounded 100-step transaction history; one
continuous stroke is one undo step. Resource edits are canonically written into the main `.p8`
resource sections while preserving Lua, metadata, and unknown sections. Compatible compiled carts
are patched in memory so Run sees a committed resource edit immediately. Export `.cart` preserves
the complete 32 KiB payload. Export
`.p8.png` embeds the editable label in the carrier image without changing payload bits; importing a
PNG still cannot recover source text.

The Sprite and Label palettes use the exact colours written by their editors, including hover and
selected states. Map cells default to value `0`, which means every untouched cell references Sprite
0; keep Sprite 0 blank when an empty-looking map is desired. The Flags 16×16 main grid is directly
clickable and no duplicate sprite navigator is shown. The SFX editor keeps its 64-sound browser and
Play/Stop controls above a responsive 32-step pitch grid; populated sounds are marked, the selected
step has direct previous/next, copy-previous and mute actions, and arrow keys edit step/pitch while
Space previews. SFX and the current Music pattern use the independent Web Audio preview module
without compiling or leaving Resources. Each Music channel has an Edit SFX action that opens the
referenced sound in the sibling editor. This lightweight preview approximates PICO-8
instruments/effects; Run remains the final runtime-accurate audio check.

The Code workspace shows a source projection for `.p8` files: the preamble, Lua, and unknown
non-asset sections remain editable, while `__gfx__`, `__map__`, `__gff__`, `__sfx__`, `__music__`,
and `__label__` stay hidden. Edits are merged into the complete cart document without modifying
those asset sections, so compile, project persistence, and `.p8` export still receive full source.
The prototype cart controls remain available on the standalone player shell, but are hidden when
the shell is embedded in the IDE Run workspace. The embedded desktop shell uses equal left and
right spacing around the game canvas, with the official menu in the right-hand space. The game
therefore stays centered while controls, pause, sound, and fullscreen remain fully visible.

## Project templates

The template selector is only for creating a new project; changing it never rewrites the project
currently open in the editor. The Code toolbar now previews what the selected template contains,
lists every file that will be created, and changes the create button to include the template name.
Accept or edit the visible suggested project name, then click that button; the IDE creates and opens
a separate project. Hello world and Blank create `main.p8`; Platformer creates a playable one-file
starter; Multi-file cart creates `main.p8` plus `lib/player.lua` and wires them with `#include`.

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
- local multi-project persistence, templates, folder paths, active/main file selection, snapshots,
  `.p8`/`.p8.png` and project archive import/export are implemented;
- the editor provides overlay syntax highlighting and line numbers, search/replace, goto-line,
  tab indentation, API reference, live character/token/UTF-8 limits, debounced save and auto compile;
- diagnostics link back to source lines; stale compile results are discarded by revision/sequence;
- sprite/map/flags/music/SFX/label editing round-trips through `.p8`; sprite transforms/animation,
  shared map/GFX memory guidance, direct Flags selection, semantic SFX fields, clearer music flow
  editing, and compile-free local audio preview are present;
- Run/Stop/Restart/Fullscreen, virtual controls, persisted keyboard mapping, runtime-log clearing,
  and save-file inspect/clear controls are implemented;
- the PWA service worker caches the same-origin player/compiler shell, Shrinko8 archive, and the
  pinned Pyodide 0.26.2 core plus stdlib. Each cache-version install reloads source assets so a new
  shell cannot silently retain stale UI modules. The default Worker path is self-contained; an explicit
  `compiler-worker.js?pyodide=cdn` query remains available only as a diagnostic fallback. The
  bundle is about 13 MB before browser caching, so cold-start size is a product metric. The
  cache-warm Worker/Pyodide baseline is `init_ms=557`, `compile_ms=4` in
  `artifacts/browser/no-cli-compiler-performance-verification.json`; this is not a network-cold
  measurement;
- `public/music-resource-smoke.html` is a compatibility page backed by the no-CLI sample cart in
  `public/carts/music_resource.cart`. It checks the official runtime's
  `peek(0x3100..0x3103)` and `stat(57)` logs; it does not assert audible output and is not a
  source-to-official-PXA golden test;
- archive v1→v2 migration and explicit file-conflict merge modes are implemented; collaboration
  and a native Tauri shell remain deferred;
- IDE Run/switch deliberately creates a fresh VM while reusing the cached runtime URLs. For a
  project that intentionally bundles named carts, `Pico8Player.loadCarts()` supports the official
  Lua `LOAD("name.p8")` path inside one VM; the verified fixture is
  `public/multicart-load-smoke.html`. This does not turn arbitrary host-selected payloads into a
  hot-switch API: the reset probe still keeps the original cart after `_cartdat/_cartname`
  replacement;
- official byte-for-byte PXA compatibility is not promised. Use the official CLI fallback when
  that exactness is a product requirement.
