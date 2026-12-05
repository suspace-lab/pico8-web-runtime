# Celeste Classic 2 external-cart experiment

- Repository: <https://github.com/ExOK/Celeste2>
- Commit: `f3820ba29c04e63813815c898dac60b18a3a8bd5`
- Commit date: 2021-01-29
- Selected cart: `celeste2.p8`, described by the repository as the final published cartridge
- Original cart SHA-256:
  `35b39f1b7ac84acc1cbda7b6892adf7cbfeba5b8642fa9deb135057515df449a`
- Original size: 26,938 bytes
- Original version field: 29

The exact downloaded cart and its seven `#include` files are preserved under `source/`.
`celeste2-web.p8` is the experimental export input. Its only intentional change from the
downloaded cart is appending a one-row zero `__label__`, because the local PICO-8 HTML exporter
requires a captured label. The gameplay code and resource sections are unchanged; includes are
resolved from the sibling source files copied next to it for export.

This copy is used only as an external compatibility/research fixture. The upstream repository
does not expose a clear top-level license file in the inspected revision, so no redistribution or
product-use conclusion is made here.
