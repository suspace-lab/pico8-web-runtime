# Player compatibility smoke

These fixtures are intentionally outside `samples/` because they are not official-export golden
carts. They exercise the Player SDK bridge with `cartdata()`, `dget/dset()`, `btn(1)`, and a
known-color draw baseline:

- `raw_input.p8`: `btn(1)` is read from `_draw`; this currently remains a compatibility partial.
- `raw_input_update.p8`: the same input is read from `_update`; this is the passing control.
- `raw_color.p8`: draws `cls(8)` without input, isolating payload execution and canvas probing.

Build its independent payload without the official CLI:

```bash
python3 scripts/compile_p8.py \
  experiments/player-runtime-smoke/runtime_smoke.p8 \
  -o artifacts/independent-payloads/runtime_smoke.cart
```

Then serve the repository and open:

```text
http://127.0.0.1:8126/public/input-audio-persistence-smoke.html
```

For the visual input probes, open `public/input-visual-smoke.html` and choose the fixture through
the query string, for example:

```text
http://127.0.0.1:8127/public/input-visual-smoke.html?fixture=raw_input_update
```

The current run is a diagnostic gate: it confirms shell button injection and audio initialization,
but it does not claim Lua input consumption or save persistence until the second-VM runtime event
path is made deterministic. See `artifacts/browser/input-audio-persistence-verification.json`.

The host-setButtons experiment for `raw_input_update` is recorded in
`artifacts/browser/input-visual-update-verification.json`: the runtime advances from frame 22 to
136, the button bridge changes 0 → 2 → 0, and the canvas changes black → color 8 → black. This
isolates the earlier failure to the `_draw`-sampling fixture rather than payload loading or the
host bridge itself.
