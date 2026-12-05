# Lexaloffle PXA compressor reference

`scripts/official_pxa.py` contains an independent Python translation of the
PXA compression snippets published by PICO-8 author Joseph White for PICO-8
0.2.4c:

https://github.com/dansanderson/lexaloffle/blob/main/pxa_compress_snippets.c

The reference is MIT licensed; the license text is preserved in this
directory. The translated implementation is separately compared byte for byte
with locally generated PICO-8 0.2.7 fixtures, because source provenance alone
does not prove that later releases kept the same behavior.
