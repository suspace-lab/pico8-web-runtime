# Player SDK API

The current browser API is exported by `public/player-sdk.js`.

```html
<div id="player"></div>
<script type="module">
  import { Pico8Player } from "./player-sdk.js";
  const player = new Pico8Player("#player", { shellUrl: "index.html" });
  await player.load(payloadBytes, { filename: "game.p8" });
  player.addEventListener("running", event => console.log(event.detail.filename));
  player.start();
</script>
```

`payloadBytes` must be a 32,768-byte `Uint8Array` or `ArrayBuffer`. `load` removes the previous
iframe, creates a new VM, injects the payload through the same-origin shell, and emits `loaded`.
`start` begins the official shell. For audible sound, call it from a user gesture in the host or
inside the shell because browsers may suspend an AudioContext otherwise.

Methods:

- `load(payload, { filename, title, className })`: replace the current VM.
- `start()`: run the cart in the current shell.
- `restart()`: call the supported `Module.pico8Reset()` path.
- `setButtons(bitfield)`: set player-one PICO-8 button bits.
- `dispose()`: remove the iframe and listeners; call before discarding the instance.

Events currently forwarded from the shell are `loaded`, `running`, `restarted`, `log`, and
`error`. The SDK intentionally does not expose arbitrary Emscripten or undocumented WASM
functions. Same-VM cart hot switching is not part of the contract.
