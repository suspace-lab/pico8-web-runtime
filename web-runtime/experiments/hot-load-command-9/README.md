# Command-9 in-VM hot-load experiment (failed)

The static runtime exposes a dropped-cart bridge through `p8_dropped_cart`,
`p8_dropped_cart_name`, and `codo_command=9`. This directory preserves the exact host and
single official empty-cart runtime used for two browser tests on 2026-07-10:

1. Pass a FileReader-shaped `data:application/octet-stream;base64,...` value.
2. Pass a same-origin HTTP URL (`/public/carts/a.p8`).

In both cases the runtime consumed command 9 and logged `loading url_str: ...`, while the
Emscripten `Module` object and iframe document remained identical. It never logged a successful
`loaded cartridge` / new `run_cart`, and `Module.pico8Reset()` afterwards still logged
`current_filename: empty.p8`. Therefore command consumption is **not** treated as load success.

Evidence:

- `browser-console.json`: captured browser console records for the URL attempt and reset.
- `network-observations.txt`: relevant HTTP requests.
- `../../artifacts/screenshots/prototype-cart-a.png`: first data-URL attempt (canvas remained empty).
- `../../artifacts/screenshots/prototype-url-cart-a.png`: URL attempt (canvas remained empty).

## Follow-up: real official `p8_drop_file` path

The host page now calls the exported shell handler itself with a real browser `File` object,
so this is the FileReader path used by an actual drag/drop event, not a direct assignment to
`p8_dropped_cart`. The browser console proves that FileReader completed and command 9 reached
the runtime:

```text
calling official p8_drop_file with File a.p8 (278 bytes)
[codo] loading url_str: data:text/plain;base64,...
```

The command is consumed without a new `run_cart`, `mount_embedded_cart`, or `current_filename:
a.p8` record; the host times out after 3.5 s and preserves the original Module/document identity.
Thus the result remains **failed for true same-VM hot switching**. The runtime has a visible
drop bridge, but the v0.2.7 export shell does not expose a browser-callable successful reload
path for a raw `.p8` source cart. This is stronger evidence than the earlier direct-variable
experiment and is why the shared-runtime prototype uses payload replacement plus a fresh
runtime initialization instead of claiming hot reload.

## Follow-up: valid `.p8.png` drop

On 2026-07-15 the same page also loaded the real `third_party/shrinko8/test_compare/genend.p8.png`
fixture (9,266 bytes, 160x205 RGBA) and passed it through the official `p8_drop_file` handler.
The page recorded:

```text
same runtime instance: Module=true, document=true
calling official p8_drop_file with File genend.p8.png (9266 bytes)
ERROR: timeout waiting for runtime to report genend.p8.png; runtime console delta:
```

No `loaded cartridge`, `mount_embedded_cart`, `run_cart`, or `current_filename: genend.p8.png`
appeared. This rules out the narrower explanation that the earlier failure was caused only by
passing raw Lua source: both a `.p8` source and a valid PICO-8 PNG fail at the same command-9
boundary in this official v0.2.7 export. Machine-readable evidence is in
`browser-console-png-file-drop-2026-07-15.json` and
`../../artifacts/browser/command-9-format-differential-verification.json`.
