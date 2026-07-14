# Cart code decompression verification

- Samples: 11
- All decoded Lua matches source: **True**
- Encodings: `{"pxa": 5, "raw": 6}`
- PXA implementation reference: FAKE-08 commit `814991a2571ad3970e386cef48f3b148aa1c27b9`, which credits Zepto8.

| Sample | Encoding | Encoded bytes | Decoded bytes | Decoded SHA-256 | Matches `.p8` Lua |
|---|---|---:|---:|---|---|
| constant_a | raw | 77 | 77 | `555d4d24b328f2e60d960bcc36fbe52572802953f01d0a03cb3cba9f2fba8a05` | True |
| constant_b | raw | 77 | 77 | `7baaecbd1bf14a8620ed30f8cbf0f11a32fe64993286b0d090437a03f89a920f` | True |
| empty | raw | 27 | 27 | `16cd424478d63a2a01e15734f3d904a0b182c68be4251f52c80411badb9f4cb4` | True |
| length_long | pxa | 332 | 2112 | `edddd397020c98657e7dda27a3f93abbe82f19334a98c43e12833570231ed585` | True |
| length_short | raw | 60 | 60 | `4a1795b18a5e1c3a95cce139a4dd1740c8b158cb4aad3b3fdd995a83ca7d764f` | True |
| map_a | raw | 78 | 78 | `1e6d8cc306158088c3d589496dd634ef4156cd46e3a6bcf6c5f970fd01e9d3cf` | True |
| map_b | raw | 78 | 78 | `1e6d8cc306158088c3d589496dd634ef4156cd46e3a6bcf6c5f970fd01e9d3cf` | True |
| sfx_a | pxa | 90 | 96 | `c5fee767a59e8bcc6cadc962fd36ab648ddf5fc30542c901c31d5b48b9882e32` | True |
| sfx_b | pxa | 90 | 96 | `c5fee767a59e8bcc6cadc962fd36ab648ddf5fc30542c901c31d5b48b9882e32` | True |
| sprite_a | pxa | 88 | 88 | `31f116656ff390559da098a065cd1aa646a23e9dc6477022bc7a3625115e25f8` | True |
| sprite_b | pxa | 88 | 88 | `31f116656ff390559da098a065cd1aa646a23e9dc6477022bc7a3625115e25f8` | True |
