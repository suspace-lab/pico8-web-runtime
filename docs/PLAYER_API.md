# Player SDK API

The current browser API is exported by `public/player-sdk.js`.

```html
<div id="player"></div>
<script type="module">
  import { Pico8Player } from "./player-sdk.js";
  const player = new Pico8Player("#player", { shellUrl: "index.html" });
  await player.load(payloadBytes, { filename: "game.p8" });
  player.addEventListener("started", event => console.log("shell started", event.detail.filename));
  player.addEventListener("running", event => console.log("runtime reported", event.detail.filename));
  player.start();
</script>
```

`payloadBytes` must be a 32,768-byte `Uint8Array` or `ArrayBuffer`. `load` removes the previous
iframe, creates a new VM, injects the payload through the same-origin shell, and emits `loaded`.
`start` begins the official shell. For audible sound, call it from a user gesture in the host or
inside the shell because browsers may suspend an AudioContext otherwise.
SDK-created iframes mark the shell as embedded. On desktop pointers, the host adds equal side
space around the centered game canvas and the shell places its controls/pause/sound/fullscreen
column in the right-hand space. Standalone, touch, and fullscreen keep the official geometry.

Methods:

- `load(payload, { filename, title, className })`: replace the current VM.
- `loadCarts([{ payload, filename }], { filename, title, className })`: inject 1–32 fixed-size
  payload blocks into one fresh VM. The first entry is the cart started at boot; the official
  runtime receives all names through `_cartname` and all bytes through contiguous `_cartdat`.
- `start()`: run the cart in the current shell.
- `restart()`: call the supported `Module.pico8Reset()` path.
- `pause()` / `resume()`: request the official shell's `Module.pico8SetPaused()` path and
  pause/resume the Emscripten main loop as a deterministic host fallback. The event detail
  includes `paused` (host state) and `pico8Paused` (the runtime's asynchronously reported state).
- `resumeAudio()`: synchronously call the same-origin shell audio creation/resume path when
  available, then send the shell command fallback; call directly from a user gesture. The final
  `AudioContext.state` remains browser-policy dependent (see `public/audio-gesture-smoke.html`).
- `toggleSound()`: call the official shell's `Module.pico8ToggleSound()` path.
- `setButtons(bitfield)`: set player-one PICO-8 button bits.
- `dispose()`: remove the iframe and listeners; call before discarding the instance.

`loaded` includes `cartCount` and `cartNames` for multicarts. Events currently exposed are
`loaded`, `started`, `running`, `restarted`, `paused`, `resumed`, `audio`, `sound-toggled`,
`disposed`, `log`, and `error`. `started` is emitted
after the shell's `p8_run_cart()` call returns and includes a boolean `running` shell flag;
`running` is emitted when the shell's runtime print callback observes
`run_cart current_filename`. The two signals are separate because repeated fresh VMs can expose
the shell flag without repeating that print callback in an embedded browser. The SDK intentionally does not
expose arbitrary Emscripten or undocumented WASM functions. A bundled cart can call the official
Lua `LOAD("name.p8")` function to switch to another filename already supplied to `loadCarts()`;
this path is verified by `public/multicart-load-smoke.html` and keeps the same iframe/document/
`Module`. The SDK still does not promise a host-side arbitrary-payload hot-switch API: when the
host selects a new payload, dispose and create a fresh VM.
