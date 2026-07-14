# No-CLI raw/PXA boundary sweep

This sweep uses the pinned Shrinko8 compiler only. It describes the independent
selection rule around the official v0.2.7 evidence gap; it is not an official cutoff.

| target bytes | observed bytes | encoding | raw wire | forced PXA wire |
|---:|---:|---|---:|---:|
| 76 | 76 | pxa | 76 | 19 |
| 77 | 77 | pxa | 77 | 19 |
| 78 | 78 | pxa | 78 | 20 |
| 79 | 79 | pxa | 79 | 18 |
| 80 | 80 | pxa | 80 | 19 |
| 81 | 81 | pxa | 81 | 20 |
| 82 | 82 | pxa | 82 | 21 |
| 83 | 83 | pxa | 83 | 18 |
| 84 | 84 | pxa | 84 | 19 |
| 85 | 85 | pxa | 85 | 20 |
| 86 | 86 | pxa | 86 | 21 |
| 87 | 87 | pxa | 87 | 18 |
| 88 | 88 | pxa | 88 | 19 |
| 89 | 89 | pxa | 89 | 20 |
| 90 | 90 | pxa | 90 | 21 |

Official evidence still brackets the exporter transition at [79, 87] decoded bytes.
The independent compiler's 80-byte threshold is therefore a documented heuristic,
not a byte-identity claim.
