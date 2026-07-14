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

## Planned packages

- `packages/cart-format`: payload validation, PXA decode, manifests, and multi-cart packing.
- `packages/compiler-worker`: browser Worker protocol and compiler implementation.
- `packages/player`: runtime asset manifest, iframe lifecycle, input/audio bridge, and events.
- `apps/web`: IDE shell and user-facing routes.
- `research/` or existing `scripts/`, `exports/`, `artifacts/`, `experiments/`: reproducible
  investigation evidence, not application dependencies.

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
`public/compiler/shrinko8-runtime.zip` archive. `public/compiler-smoke.html` is the browser-side
complex-cart smoke test.

## Player lifecycle

`load(payload)` disposes the previous VM, creates a new isolated runtime instance, and emits
`loading`, `running`, `runtime-error`, or `stopped`. `restart()` calls the known reset path for the
current instance. `dispose()` removes the iframe, closes audio resources where available, revokes
Blob URLs, and detaches listeners. Same-VM hot switching is intentionally not part of this API.

The current implementation is `public/player-sdk.js`; `public/player-sdk-smoke.html` verifies
load, start, restart, runtime event forwarding, and iframe disposal. The shell adds an instance
query to the dynamically injected `bootstrap.js` so browser caches cannot resurrect an older
bridge while the large runtime/WASM assets remain cacheable.

`Pico8Player.loadCarts()` accepts up to 32 validated 32 KiB blocks and generates the same
multi-cart shape observed in the official export: `_cartname=[...]` plus contiguous `_cartdat`.
`public/multicart-sdk-smoke.html` probes the resulting runtime globals and verifies two blocks
are visible before the first cart starts. This is a multi-cart payload transport check, not a
claim that arbitrary same-VM `load()`/`reload()` hot switching has been solved.

## Compatibility policy

Every runtime asset has a PICO-8 version and SHA-256. Semantic compiler compatibility means:

1. resource bytes match the expected memory map;
2. decoded code matches the expected preprocessed Lua;
3. the versioned runtime runs the payload and the fixture behavior passes.

Byte-identical PXA output is a separate optional property and must never be inferred from a
successful run.
