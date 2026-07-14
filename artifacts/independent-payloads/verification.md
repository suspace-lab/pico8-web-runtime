# Independent compiler verification

- Shrinko8 commit: `5bf57274b35f0533413cd03b12204c8765d14372`
- Official PICO-8 CLI invoked: `false`
- Controlled samples with byte-exact payload: **8/11**

| sample | exact payload | generated code | first diff |
|---|---:|---|---:|
| empty | True | raw / 27 B | None |
| constant_a | True | raw / 77 B | None |
| constant_b | True | raw / 77 B | None |
| sprite_a | False | pxa / 88 B | 17218 |
| sprite_b | False | pxa / 88 B | 17218 |
| map_a | True | raw / 78 B | None |
| map_b | True | raw / 78 B | None |
| sfx_a | True | pxa / 96 B | None |
| sfx_b | True | pxa / 96 B | None |
| length_short | True | raw / 60 B | None |
| length_long | False | pxa / 2112 B | 17159 |
| celeste2 | n/a | pxa / 45718 B | n/a |
| music_resource | n/a | pxa / 230 B | n/a |
