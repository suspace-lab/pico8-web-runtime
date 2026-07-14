# Observed raw/PXA boundary

| cart | official encoding | decoded code bytes | encoded bytes |
|---|---|---:|---:|
| constant_a | raw | 77 | 77 |
| constant_b | raw | 77 | 77 |
| empty | raw | 27 | 27 |
| length_long | pxa | 2112 | 332 |
| length_short | raw | 60 | 60 |
| map_a | raw | 78 | 78 |
| map_b | raw | 78 | 78 |
| sfx_a | pxa | 96 | 90 |
| sfx_b | pxa | 96 | 90 |
| sprite_a | pxa | 88 | 88 |
| sprite_b | pxa | 88 | 88 |

The controlled official exports show raw code through 78 bytes and PXA starting at 88 bytes. The evidence therefore brackets, but does not prove, an exact cutoff in [79, 87].
The no-CLI compiler uses 80 bytes as an explicit inferred heuristic. A future exact-boundary experiment must add valid official carts one at a time; no new PICO-8 process is launched by this script.
