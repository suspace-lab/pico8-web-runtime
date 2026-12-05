# Iframe shared-runtime experiment (not selected)

This directory preserves the iframe host and bootstrap used while testing the allowed
"destroy iframe, reuse runtime files" fallback. Structural reuse worked: each iframe fetched one
32 KiB payload plus the same runtime/WASM URLs. In the in-app browser, however, the iframe-owned
WebAudio context remained `suspended`, and the runtime stopped after
`codo_sound_init mix_buffer_size: 1024` before mounting the cart.

Adding `allow="autoplay"`, clicking the official play control inside the iframe, and falling back
to a runtime-owned audio context did not change that result. The final `public/` prototype uses a
top-level official player shell instead; it keeps the same payload/runtime separation and avoids
the iframe audio policy failure.
