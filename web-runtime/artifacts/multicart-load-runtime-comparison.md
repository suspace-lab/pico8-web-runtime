# Official bundled runtime comparison

- Official carts: `multicart_load_main.p8, multicart_load_data.p8`
- Payload: 65536 bytes / `6ee58e862c9c0b5d4772626a842baec604629399d82195e587b4da0fb2299a4e`

| Check | Result |
|---|---|
| `payload_manifest_matches` | **True** |
| `two_fixed_cart_blocks` | **True** |
| `names_match_manifest` | **True** |
| `shared_wasm_binary` | **True** |
| `shared_runtime_after_wasm_filename_normalization` | **True** |
| `shared_html_after_js_filename_normalization` | **True** |
| `single_reference_is_one_cart` | **True** |

The official bundled export carries a larger cart header/payload, but the WASM and normalized runtime/HTML shell match the single-cart official export.
