#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

python3 scripts/fetch_pyodide_assets.py
python3 scripts/build_browser_compiler_assets.py
python3 scripts/compile_p8.py experiments/player-runtime-smoke/animated_input.p8 \
  --output artifacts/independent-payloads/animated_input.cart \
  --manifest artifacts/independent-payloads/animated_input.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/raw_input.p8 \
  --output artifacts/independent-payloads/raw_input.cart \
  --manifest artifacts/independent-payloads/raw_input.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/raw_input_update.p8 \
  --output artifacts/independent-payloads/raw_input_update.cart \
  --manifest artifacts/independent-payloads/raw_input_update.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/raw_input_draw_if.p8 \
  --output artifacts/independent-payloads/raw_input_draw_if.cart \
  --manifest artifacts/independent-payloads/raw_input_draw_if.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/raw_color.p8 \
  --output artifacts/independent-payloads/raw_color.cart \
  --manifest artifacts/independent-payloads/raw_color.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/frame_counter.p8 \
  --output artifacts/independent-payloads/frame_counter.cart \
  --manifest artifacts/independent-payloads/frame_counter.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/animated_simple.p8 \
  --output artifacts/independent-payloads/animated_simple.cart \
  --manifest artifacts/independent-payloads/animated_simple.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/animated_modulo.p8 \
  --output artifacts/independent-payloads/animated_modulo.cart \
  --manifest artifacts/independent-payloads/animated_modulo.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/animated_printh.p8 \
  --output artifacts/independent-payloads/animated_printh.cart \
  --manifest artifacts/independent-payloads/animated_printh.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/animated_fixed.p8 \
  --output artifacts/independent-payloads/animated_fixed.cart \
  --manifest artifacts/independent-payloads/animated_fixed.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/save_persistence.p8 \
  --output artifacts/independent-payloads/save_persistence.cart \
  --manifest artifacts/independent-payloads/save_persistence.json >/dev/null
python3 scripts/compile_p8.py experiments/player-runtime-smoke/save_persistence_fresh.p8 \
  --output artifacts/independent-payloads/save_persistence_fresh.cart \
  --manifest artifacts/independent-payloads/save_persistence_fresh.json >/dev/null
python3 scripts/compile_p8.py samples/music_resource.p8 \
  --output artifacts/independent-payloads/music_resource.cart \
  --manifest artifacts/independent-payloads/music_resource.json >/dev/null
python3 scripts/compile_p8.py samples/music_resource.p8 \
  --output public/carts/music_resource.cart >/dev/null
python3 scripts/compile_p8.py samples/multicart_load_main.p8 \
  --output artifacts/independent-payloads/multicart_load_main.cart \
  --manifest artifacts/independent-payloads/multicart_load_main.json >/dev/null
python3 scripts/compile_p8.py samples/multicart_load_data.p8 \
  --output artifacts/independent-payloads/multicart_load_data.cart \
  --manifest artifacts/independent-payloads/multicart_load_data.json >/dev/null
python3 scripts/pack_multicart.py \
  main.p8=artifacts/independent-payloads/multicart_load_main.cart \
  multicart_load_data.p8=artifacts/independent-payloads/multicart_load_data.cart \
  --output artifacts/multicart/load-main-data.cartpack \
  --manifest artifacts/multicart/load-main-data.manifest.json
python3 -m unittest -v tests/test_decompress_cart_code.py tests/test_compile_p8.py tests/test_browser_compiler_assets.py tests/test_multicart.py tests/test_pxa_boundary_sweep.py tests/test_official_pxa_boundary.py tests/test_official_pxa.py tests/test_pxa_literal_boundaries.py tests/test_official_preprocess.py tests/test_save_url.py tests/test_p8_png_encoder.py tests/test_renderer_cli.py tests/test_music_fixture.py tests/test_player_surface.py tests/test_worker_hardening.py tests/test_exact_audio.py tests/test_exact_graphics.py
node scripts/cart_format_check.mjs
node scripts/cart_source_check.mjs
node scripts/core_architecture_check.mjs
node scripts/resource_audio_preview_check.mjs
node scripts/pico_renderer_check.mjs
node scripts/pico_scene_check.mjs
node scripts/p8_png_encode_check.mjs
png_check_tmp="$(mktemp -d)"
trap 'rm -rf "${png_check_tmp}"' EXIT
python3 scripts/compile_p8.py third_party/shrinko8/test_compare/genend.p8 \
  --output "${png_check_tmp}/genend.cart" >/dev/null
python3 scripts/p8_png_check.py third_party/shrinko8/test_compare/genend.p8.png \
  --expected-semantic "${png_check_tmp}/genend.cart"
trap - EXIT
rm -rf "${png_check_tmp}"
python3 scripts/verify_independent_compiler.py
python3 scripts/build_compatibility_report.py
python3 scripts/compare_multicart_runtime.py \
  --json artifacts/multicart-load-runtime-comparison.json \
  --markdown artifacts/multicart-load-runtime-comparison.md
python3 scripts/build_independent_celeste2_player.py
python3 scripts/compare_pxa.py \
  --pair sprite_a artifacts/payloads/sprite_a-cart-payload.bin artifacts/independent-payloads/sprite_a.cart \
  --pair sprite_b artifacts/payloads/sprite_b-cart-payload.bin artifacts/independent-payloads/sprite_b.cart \
  --pair sfx_a artifacts/payloads/sfx_a-cart-payload.bin artifacts/independent-payloads/sfx_a.cart \
  --pair sfx_b artifacts/payloads/sfx_b-cart-payload.bin artifacts/independent-payloads/sfx_b.cart \
  --pair length_long artifacts/payloads/length_long-cart-payload.bin artifacts/independent-payloads/length_long.cart \
  --pair multicart_load_main artifacts/payloads/multicart_load_main-cart-payloads/00-multicart_load_main.p8.bin artifacts/independent-payloads/multicart_load_main.cart \
  --pair multicart_load_data artifacts/payloads/multicart_load_main-cart-payloads/01-multicart_load_data.p8.bin artifacts/independent-payloads/multicart_load_data.cart \
  --json artifacts/pxa-comparison.json --markdown artifacts/pxa-comparison.md
python3 scripts/summarize_pxa_boundary.py \
  --json artifacts/pxa-boundary.json --markdown artifacts/pxa-boundary.md
python3 scripts/sweep_pxa_boundary.py \
  --json artifacts/pxa-boundary-sweep.json --markdown artifacts/pxa-boundary-sweep.md
python3 -m py_compile scripts/*.py
for javascript in public/bootstrap.js public/player-sdk.js public/compiler-client.js public/compiler-worker.js public/cart-format.js public/cart-source.js public/pico-audio-engine.js public/pico-renderer.js public/pico-scene.js public/pico-renderer-browser.js public/resource-audio-preview.js public/core/project-model.js public/core/project-templates.js public/core/resource-workspaces.js public/core/runtime-core.js public/p8-png.js public/project-store.js public/ide.js scripts/cart_format_check.mjs scripts/cart_source_check.mjs scripts/core_architecture_check.mjs scripts/resource_audio_preview_check.mjs scripts/pico_renderer_check.mjs scripts/pico_scene_check.mjs scripts/p8_png_encode_check.mjs scripts/render_pico_audio.mjs scripts/render_pico_scene.mjs scripts/capture_edu_audio_oracle.mjs scripts/compare_edu_audio.mjs scripts/capture_edu_graphics_oracle.mjs scripts/compare_edu_graphics.mjs; do
  node --check "${javascript}"
done
git diff --check
python3 scripts/pack_multicart.py \
  main.p8=artifacts/payloads/constant_a-cart-payload.bin \
  data.p8=artifacts/payloads/constant_b-cart-payload.bin \
  --output artifacts/multicart/constant-ab.cartpack \
  --manifest artifacts/multicart/constant-ab.manifest.json
python3 scripts/pack_multicart.py \
  main.p8=artifacts/independent-payloads/multicart_load_main.cart \
  multicart_load_data.p8=artifacts/independent-payloads/multicart_load_data.cart \
  --output artifacts/multicart/load-main-data.cartpack \
  --manifest artifacts/multicart/load-main-data.manifest.json
python3 scripts/build_release.py
python3 scripts/check_release.py

echo "No-CLI compiler, compatibility, release provenance, and static verification completed."
echo "For browser API/UI: ./scripts/run_browser_compiler.sh --port 8124"
