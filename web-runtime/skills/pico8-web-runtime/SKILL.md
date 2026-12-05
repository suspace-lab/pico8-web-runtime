---
name: pico8-web-runtime
description: Develop, analyze, validate, or operate this repository's PICO-8 v0.2.7 independent web compiler, PXA compressor, preprocessing/token rules, SAVE @URL encoder, deterministic SFX/Music PCM and WAV engine, 128x128 software renderer, labelled .p8.png generator, cart payloads, browser player, multicart runtime, or Web IDE. Use for creating PICO-8 URL/PNG carts, rendering audio or graphics without the official runtime, compiling .p8 files without the official CLI, comparing official oracle payloads, or changing compiler/runtime/media code.
---

# PICO-8 Web Runtime

Operate this repository through versioned evidence and existing deterministic scripts. Preserve the
distinction between a v0.2.7-proven result and an untested cross-version assumption.

## Load only the relevant context

1. Read `docs/RESEARCH-INDEX.md` before research, format, compiler, or compatibility work.
2. Read `docs/V027-COMPILER-REPRODUCTION.md` for `.p8` compilation, PXA, preprocessing, token,
   or `SAVE @URL` work.
3. Read `docs/ARCHITECTURE.md` plus `docs/PLAYER_API.md` for player/runtime/multicart work.
4. Read `docs/INDEPENDENT-MEDIA-STACK.md` for PCM/WAV, renderer, or `.p8.png` work.
5. Read `docs/EXACT-V027.md` before making any official pixel-exact or sample-exact claim.
6. Read `docs/IDE.md` for project persistence, resource editors, or browser IDE work.
7. Use `FINDINGS.md` only when the summarized docs point to historical experiments or failed paths.

## Preserve these boundaries

- Lock byte-exact claims to PICO-8 v0.2.7 and the recorded oracle hashes. Begin any other version
  as `semantic/unknown-wire` until a new golden suite passes.
- Do not invoke the official executable merely to compile a cart. The normal path is
  `scripts/compile_p8.py` and must report `official_cli_invoked: false`.
- Invoke a locally licensed official PICO-8 only when the user asks to recapture/export or a
  versioned oracle is genuinely required. Record version, binary hash, inputs, outputs, and command.
- Never copy, package, commit, or redistribute the PICO-8 executable, `pico8.dat`, or unlicensed
  official runtime assets.
- Treat cart/project input as untrusted. Keep include paths inside the project root, preserve file
  count/size limits, and never interpolate an untrusted filename into JavaScript.
- Preserve unrelated user changes. This repository may have generated artifacts and a dirty parent
  worktree; inspect before editing and do not restore or delete unrelated paths.

## Choose the operation

### Compile `.p8` without the official CLI

Run:

```bash
python3 scripts/compile_p8.py input.p8 \
  -o /tmp/output.cart \
  --manifest /tmp/output.json
```

Require:

- exactly `0x8000` payload bytes;
- no lexer errors and `tokens.within_limit == true`;
- decoded code equal to the preprocessed source;
- resource offsets unchanged;
- raw/PXA selection from actual candidate sizes, never a source-length threshold.

The v0.2.7 selection rule is `force_compress or pxa_size <= raw_size`. A size tie selects PXA.

### Create a PICO-8 EDU URL cart

Prefer small code/GFX-only carts. Run:

```bash
python3 scripts/save_url.py input.p8
```

The command uses a temporary payload unless `--payload path.cart` is supplied. Verify that the
result is at most 2039 visible characters. Explain an overflow as an official format limit, not a
compressor failure. `c` contains only the selected code stream; `g` contains sprite RLE. Map,
flags, music, and SFX are not represented by this URL format.

For a newly authored URL cart:

1. Add a readable fixture under `samples/` when it is useful to retain.
2. Compile it and inspect the manifest.
3. Generate the URL.
4. Decode it with `decode_url()` and compare the code stream/GFX to the compiled payload.
5. Report URL length, tokens, decoded bytes, selected encoding, and compressed bytes.

### Analyze or change PXA

Use `scripts/official_pxa.py`, not Shrinko8's heuristic compressor, for v0.2.7 output. Preserve:

- the 4096-bucket three-byte official hash;
- ascending candidate order and 32767 offset window;
- overlapping matches and official score/tie behavior;
- MTF literal bit costs and 1/2-position lookahead;
- bitwriter/MTF snapshots and the 32-byte raw-block rewrite check.

After a change, run the official boundary, mixed-oracle, round-trip, controlled-payload, and
Celeste 2 tests. Do not label a valid but different PXA stream byte-exact.

### Analyze preprocessing or token counting

Use Shrinko8 for lexical/source mapping and `scripts/official_preprocess.py` for v0.2.7 behavior.
Preserve included-file terminal newlines and official return separators. Check Celeste 2's exact
45,733-byte expansion and 8177-token baseline.

The free token values are `, . : ; :: ) ] } end local EOF`. Adjacent unary `-`/`~` before a
number is free only in the official expression contexts. Add focused fixtures for any new edge case.

### Compare against official evidence

Compare in this order:

1. payload size and memory regions;
2. resource bytes `0x0000..0x42ff`;
3. independently decoded code;
4. selected raw/PXA encoding and encoded length;
5. complete payload wire bytes;
6. runtime behavior for browser-facing changes.

Report the strongest actually proven level: structural, decoded/semantic, wire-byte, or dynamic.

### Capture a new official oracle

Do this only for an explicit version/official-evidence task. Inspect help before execution:

```bash
python3 scripts/capture_official_pxa_boundary.py --help
```

Write results to a new versioned artifact directory. Never overwrite
`artifacts/official-pxa-boundary-v027/`. Keep the licensed executable outside repository assets.

### Change the browser compiler

Rebuild its archive and manifest:

```bash
python3 scripts/build_browser_compiler_assets.py
python3 -m unittest -v tests.test_browser_compiler_assets
```

The checked-in Pyodide 0.26.2 bundle is the default; CDN is only an explicit fallback. If browser
worker state, mounting, or caching changes, exercise the real HTTP-served page and capture browser
evidence instead of inferring success from Python tests.

### Render independent audio or WAV

Use `public/pico-audio-engine.js` for deterministic PCM and `scripts/render_pico_audio.mjs` for
WAV export. Keep synthesis pure; never reintroduce `Math.random()` or a second WebAudio-only path.
At native 22050 Hz, prefer `int16Samples` for exact comparisons and `samples` for WebAudio.

```bash
node scripts/render_pico_audio.mjs cart.bin --sfx 0 -o /tmp/sfx.wav
node scripts/render_pico_audio.mjs cart.bin --song 0 -o /tmp/song.wav --flow-loops 1
node scripts/resource_audio_preview_check.mjs
python3 -m unittest -v tests.test_exact_audio
```

The v0.2.7 corpus proves sample equality for all built-in waveforms, integer pitch/volume/speed
boundaries, effects 0..7, note transitions, SFX loops, custom instruments, four-channel music,
shared multi-noise PRNG, noise/custom mixes, pattern flow, and stop flags. Do not extend that claim
to uncovered nested custom instruments, runtime music fade/mask arguments, or resampled output.

To compare a self-authored fixture against a committed oracle:

```bash
node scripts/compare_edu_audio.mjs artifacts/exact-v027/oracles/ORACLE.json \
  artifacts/exact-v027/fixtures/FIXTURE.p8 --sfx 0
```

For music use `--music-pattern N` or `--music-sequence N`. Long captures must be chunked at 4096
frames or less per official mixer call; the capture script does this automatically.

### Render graphics or build `.p8.png`

Use `PicoRenderer` for 128x128 indexed/RGBA output. Keep the core free of DOM/Canvas. Feed its
framebuffer to `encodeRendererP8Png()` for browser output, or use the standard-library CLI:

```bash
node scripts/pico_renderer_check.mjs
node scripts/pico_scene_check.mjs
node scripts/render_pico_scene.mjs cart.bin --scene samples/media-label-scene.json -o frame.png
python3 scripts/p8_png.py game.p8 -o game.p8.png --manifest /tmp/game-png.json
python3 scripts/p8_png.py game.p8 -o game.p8.png --label-scene samples/media-label-scene.json --template card --title "GAME" --author "AUTHOR"
python3 -m unittest -v tests.test_p8_png_encoder
```

Require complete payload equality after decoding the generated PNG. Do not claim PNG file-byte
identity; carrier compression and visible template art are independent choices.

For official framebuffer claims, run `python3 -m unittest -v tests.test_exact_graphics`. The
committed v0.2.7 corpus proves only the commands and boundary cases enumerated in
`docs/EXACT-V027.md`; keep P8SCII 128..255, print effects, custom fonts, and uncovered geometry
inputs marked unverified.

### Capture EDU 0.2.7 graphics or audio evidence

Keep the official JS and HTML shell outside the repository. Verify the runtime before launching
Chrome:

```bash
python3 scripts/verify_edu_oracle.py /external/pico8_edu_0207.js
```

Then use `scripts/capture_edu_graphics_oracle.mjs` or
`scripts/capture_edu_audio_oracle.mjs`. Store only self-authored carts, indexed framebuffer/PCM,
hashes, and numeric synth metadata. Never store the 2,002,331-byte official runtime. A capture is
not an exact result until the corresponding compare command returns zero mismatches and an offline
test locks the equality.

### Change player, runtime, or multicart behavior

- Treat `runtime.js` and WASM as versioned immutable assets with hashes.
- Recreate/dispose the iframe VM for host-selected arbitrary payload changes.
- Keep bundled Lua `LOAD("name.p8")` as a separate same-VM capability.
- Retain command-9 and `_cartdat + pico8Reset()` as negative gates until new dynamic evidence exists.
- Verify load, start, restart, dispose, input, console errors, and browser-policy-dependent audio.

### Change resource or project formats

- Use `public/cart-format.js` offsets and fixed-size validation.
- Distinguish `.cart` payload mutations from `.p8` source rewrites.
- Treat `.p8.png` as a payload carrier, not source recovery.
- Keep IndexedDB canonical and project archive merge policies explicit/audited.

## Validation ladder

Run the smallest relevant tests while iterating, then the full no-CLI suite before handoff:

```bash
python3 -m unittest -v \
  tests.test_compile_p8 \
  tests.test_official_pxa \
  tests.test_official_preprocess \
  tests.test_save_url

./scripts/run_no_cli_all.sh
```

For compiler evidence changes, regenerate:

```bash
python3 scripts/verify_independent_compiler.py
python3 scripts/build_compatibility_report.py
python3 scripts/summarize_pxa_boundary.py \
  --json artifacts/pxa-boundary.json \
  --markdown artifacts/pxa-boundary.md
```

For release/runtime/cart changes, also run `scripts/build_release.py` and
`scripts/check_release.py`. Update `public/manifest.json` hashes only after resolving the exact
changed file and verifying the new deterministic output.

## Handoff requirements

- Lead with what is now proven and the exact PICO-8 version.
- Cite scripts, tests, and artifact paths that establish the claim.
- State whether the official CLI was invoked.
- State semantic versus wire-byte status and any URL/token/capacity limits.
- Keep licensing and cross-version limitations explicit.
- Update `docs/RESEARCH-INDEX.md`, the relevant focused doc, and `FINDINGS.md` when a research
  conclusion changes; do not leave stale heuristic language behind.
