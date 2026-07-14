# Shrinko8 dependency

This directory contains a pinned copy of the MIT-licensed [Shrinko8](https://github.com/thisismypassport/shrinko8) project.

- Commit: `5bf57274b35f0533413cd03b12204c8765d14372`
- License: `third_party/shrinko8/LICENSE`
- Used by: `scripts/compile_p8.py`
- Scope: `.p8` section parsing, `#include` preprocessing, PICO-8 character encoding,
  ROM layout, tokenization, and raw/PXA code compression.

The independent compiler does not use `pico8.dat` and never launches the official
PICO-8 executable. The vendored source remains separately identifiable so its MIT
copyright and license notice travel with any distribution.
