# Player compatibility smoke

This fixture is intentionally outside `samples/` because it is not an official-export golden
cart. It exercises the Player SDK bridge with `cartdata()`, `dget/dset()` and `btn(1)`.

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

The current run is a diagnostic gate: it confirms shell button injection and audio initialization,
but it does not claim Lua input consumption or save persistence until the second-VM runtime event
path is made deterministic. See `artifacts/browser/input-audio-persistence-verification.json`.
