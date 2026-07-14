#!/usr/bin/env python3
"""Assemble the dynamic-loader prototype from verified official exports."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import shutil
import sys

from extract_cart_payload import parse_export


ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / "exports" / "empty" / "wasm"
PUBLIC = ROOT / "public"

CONTROLS = r'''
<style id="prototype-controls-style">
  #prototype-controls { position:fixed; z-index:9999; top:12px; right:12px; width:330px; padding:10px; border:1px solid #53617b; border-radius:8px; background:rgba(9,11,16,.94); color:#e9edf7; font:12px ui-monospace,SFMono-Regular,Menlo,monospace; }
  #prototype-controls button { margin:0 5px 6px 0; border:1px solid #53617b; border-radius:5px; background:#253047; color:#fff; padding:7px 9px; font:inherit; cursor:pointer; }
  #prototype-status { display:block; margin:2px 0 7px; color:#79d8ff; }
  #prototype-log { max-height:145px; margin:0; overflow:auto; white-space:pre-wrap; color:#b9f5c8; font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; }
</style>
<aside id="prototype-controls" aria-label="PICO-8 cart controls">
  <button type="button" data-testid="load-a" onclick="location.href='?cart=a'">Load Cart A</button>
  <button type="button" data-testid="load-b" onclick="location.href='?cart=b'">Load Cart B</button>
  <button type="button" data-testid="restart" onclick="if(window.Module&&typeof Module.pico8Reset==='function'){Module.pico8Reset();document.querySelector('#prototype-log').textContent+='restart requested\n';}">Restart</button>
  <span id="prototype-status" data-testid="status">Select a cart, then click the play icon</span>
  <pre id="prototype-log" data-testid="log"></pre>
</aside>
<script>
  (function () {
    var cart = new URLSearchParams(location.search).get('cart') || 'a';
    document.querySelector('#prototype-status').textContent = 'Cart ' + cart.toUpperCase() + ' selected; click the play icon';
  })();
</script>
'''


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy(source: Path, destination: Path) -> dict[str, object]:
    if not source.is_file():
        raise FileNotFoundError(source)
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    return {
        "source": str(source.relative_to(ROOT)),
        "path": str(destination.relative_to(ROOT)),
        "size": destination.stat().st_size,
        "sha256": sha256(destination),
    }


def write_derived(source: Path, destination: Path, data: bytes) -> dict[str, object]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(data)
    return {
        "source": str(source.relative_to(ROOT)),
        "path": str(destination.relative_to(ROOT)),
        "size": destination.stat().st_size,
        "sha256": sha256(destination),
    }


def describe_existing(path: Path) -> dict[str, object]:
    if not path.is_file():
        raise FileNotFoundError(path)
    return {
        "source": str(path.relative_to(ROOT)),
        "path": str(path.relative_to(ROOT)),
        "size": path.stat().st_size,
        "sha256": sha256(path),
    }


def main() -> int:
    try:
        empty_js = BASE / "empty.js"
        empty_source = empty_js.read_bytes()
        _, _, empty_offsets = parse_export(empty_source)
        runtime = empty_source[empty_offsets["runtime_start"] :]

        official_html_path = BASE / "empty.html"
        official_html = official_html_path.read_text(encoding="utf-8")
        injection = 'e.src = "empty.js";'
        if official_html.count(injection) != 1:
            raise ValueError("could not find one official empty.js injection point")
        player_html = official_html.replace(
            injection,
            'var runtimeInstance = new URLSearchParams(location.search).get("instance") || "direct";\n'
            '\t\te.src = "bootstrap.js?instance=" + encodeURIComponent(runtimeInstance);',
        )
        body_marker = '<body style="padding:0px; margin:0px; background-color:#222; color:#ccc">'
        if player_html.count(body_marker) != 1:
            raise ValueError("could not find the official body marker")
        player_html = player_html.replace(body_marker, body_marker + CONTROLS, 1)

        cart_a_source = ROOT / "exports" / "constant_a" / "wasm" / "constant_a.js"
        cart_b_source = ROOT / "exports" / "constant_b" / "wasm" / "constant_b.js"
        _, cart_a, _ = parse_export(cart_a_source.read_bytes())
        _, cart_b, _ = parse_export(cart_b_source.read_bytes())

        files = [
            describe_existing(PUBLIC / "bootstrap.js"),
            write_derived(empty_js, PUBLIC / "runtime" / "runtime.js", runtime),
            copy(BASE / "empty.wasm", PUBLIC / "runtime" / "empty.wasm"),
            write_derived(official_html_path, PUBLIC / "index.html", (player_html.rstrip("\n") + "\n").encode("utf-8")),
            write_derived(cart_a_source, PUBLIC / "carts" / "a.cart", cart_a),
            write_derived(cart_b_source, PUBLIC / "carts" / "b.cart", cart_b),
        ]
        music_cart = PUBLIC / "carts" / "music_resource.cart"
        if music_cart.is_file():
            music_entry = describe_existing(music_cart)
            music_entry["source"] = "scripts/compile_p8.py samples/music_resource.p8 (no CLI)"
            files.append(music_entry)
    except (OSError, ValueError) as error:
        print(f"build_prototype.py: {error}", file=sys.stderr)
        return 1

    manifest = {
        "entrypoint": "public/index.html",
        "bootstrap": "cart payload globals followed by one extracted official v0.2.7 runtime suffix",
        "switch_level": "full page/VM reinitialization per cart; shared runtime.js and empty.wasm URLs",
        "cart_transport": "one extracted 32768-byte _cartdat block per .cart file",
        "runtime_file_count": 2,
        "cart_count": sum(1 for item in files if str(item["path"]).startswith("public/carts/")),
        "legacy_unreferenced_files": ["public/player.html"],
        "files": files,
    }
    manifest_path = PUBLIC / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"built prototype in {PUBLIC}")
    for item in files:
        print(f"{item['path']}\t{item['size']}\t{item['sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
