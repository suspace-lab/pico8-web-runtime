# FAKE-08 source cross-check

Inspected 2026-07-11 at commit
`814991a2571ad3970e386cef48f3b148aa1c27b9` (2026-06-13).

Primary repository: <https://github.com/jtothebell/fake-08>

Relevant files:

- `source/cart.cpp:82-148`: `pxa_decompress`; the source comment credits Zepto8
  `src/pico8/code.cpp`.
- `source/cart.cpp:153-205`: `.p8.png` low-bit extraction and the `0x0000`–`0x8000`
  cart memory layout.
- `source/cart.cpp:210-276`: raw, legacy `:c:\0`, and `\0pxa` code format dispatch.
- `source/cart.cpp:329-385`: textual `.p8` section parser.
- `source/vm.cpp:346-405`: memory/audio/draw-state reset and ROM reload when loading a cart.
- `source/vm.cpp:641-664`, `772-794`: queued cart change path.
- `source/vm.cpp:1274-1351`: run/reset/load behavior.

What was adopted:

- A clean Python port of the decompression algorithm in
  `scripts/decompress_cart_code.py`.
- Format and reset behavior as hypotheses to test against official PICO-8 v0.2.7 exports.

What was not adopted or claimed:

- FAKE-08's VM functions are not interfaces to the official WebAssembly runtime.
- Its cart switching implementation does not prove that official `codo_command=9` is usable.
- Its compatibility behavior is not treated as evidence unless reproduced with official exports.

License note: FAKE-08 identifies its project license as MIT and also contains third-party
components. The port records both FAKE-08 and its Zepto8 attribution; product use should retain
the applicable notices after a dedicated license review.
