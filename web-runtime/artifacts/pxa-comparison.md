# Official vs independent PXA comparison

This report distinguishes the decoded code stream from the compressed bytes. A different PXA stream is acceptable only when the decoded code and resource memory are equal and the official runtime accepts the payload.

| cart | resource equal | decoded code equal | wire equal | official bytes | independent bytes | first wire diff | differing bytes | interpretation |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| sprite_a | True | True | True | 88 | 88 | None | 0 | byte-exact PXA match |
| sprite_b | True | True | True | 88 | 88 | None | 0 | byte-exact PXA match |
| sfx_a | True | True | True | 90 | 90 | None | 0 | byte-exact PXA match |
| sfx_b | True | True | True | 90 | 90 | None | 0 | byte-exact PXA match |
| length_long | True | True | True | 332 | 332 | None | 0 | byte-exact PXA match |
| multicart_load_main | True | True | True | 147 | 147 | None | 0 | byte-exact PXA match |
| multicart_load_data | True | True | True | 62 | 62 | None | 0 | byte-exact PXA match |

For matching rows the independent PXA compressor reproduced the official stream. For non-matching rows, the semantic code hash still matches; the byte-level difference is compressor tie-breaking, not evidence of a different Lua program.
