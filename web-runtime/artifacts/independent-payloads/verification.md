# Independent compiler verification

- Shrinko8 commit: `5bf57274b35f0533413cd03b12204c8765d14372`
- Official PICO-8 CLI invoked: `false`
- Controlled samples with byte-exact payload: **11/11**

| sample | exact payload | generated code | first diff |
|---|---:|---|---:|
| empty | True | raw / 27 B | None |
| constant_a | True | raw / 77 B | None |
| constant_b | True | raw / 77 B | None |
| sprite_a | True | pxa / 88 B | None |
| sprite_b | True | pxa / 88 B | None |
| map_a | True | raw / 78 B | None |
| map_b | True | raw / 78 B | None |
| sfx_a | True | pxa / 96 B | None |
| sfx_b | True | pxa / 96 B | None |
| length_short | True | raw / 60 B | None |
| length_long | True | pxa / 2112 B | None |
| celeste2 | True | pxa / 45733 B | n/a |
| music_resource | n/a | pxa / 230 B | n/a |
