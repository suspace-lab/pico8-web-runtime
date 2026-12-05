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

The original controlled exports show raw code through 78 bytes and PXA starting at 88 bytes.
The dedicated v0.2.7 oracle adds 30 carts over 76..90 bytes. Lengths [76, 77, 78, 79, 80, 81, 82, 83, 84, 85] contain both raw and PXA results, proving there is no fixed byte threshold.
The cycle-86 fixture is an exact size tie and official PICO-8 selects PXA. The implemented rule is therefore `pxa_size <= raw_size`.
