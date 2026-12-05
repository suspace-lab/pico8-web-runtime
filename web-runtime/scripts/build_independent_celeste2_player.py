#!/usr/bin/env python3
"""Build a Celeste 2 player using a payload produced without PICO-8 CLI."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from compile_p8 import compile_p8  # noqa: E402


EXPERIMENT = ROOT / "experiments" / "complex-cart-celeste2"
SOURCE = ROOT / "external-carts" / "celeste2" / "celeste2-web.p8"
PLAYER = EXPERIMENT / "player-independent"
PAYLOAD = EXPERIMENT / "celeste2-independent.cart"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> int:
    PLAYER.mkdir(parents=True, exist_ok=True)
    manifest = compile_p8(SOURCE, PAYLOAD, EXPERIMENT / "celeste2-independent.json")

    source_index = (EXPERIMENT / "player" / "index.html").read_text(encoding="utf-8")
    source_bootstrap = (EXPERIMENT / "player" / "bootstrap.js").read_text(encoding="utf-8")
    bootstrap = source_bootstrap.replace("../celeste2.cart", "../celeste2-independent.cart")
    bootstrap = bootstrap.replace(
        "Celeste 2 running on shared runtime",
        "Celeste 2 running from independent compiler payload",
    )
    (PLAYER / "index.html").write_text(source_index, encoding="utf-8")
    (PLAYER / "bootstrap.js").write_text(bootstrap, encoding="utf-8")

    result = {
        "source": "external-carts/celeste2/celeste2-web.p8",
        "payload": "experiments/complex-cart-celeste2/celeste2-independent.cart",
        "payload_sha256": sha256(PAYLOAD.read_bytes()),
        "payload_size": len(PAYLOAD.read_bytes()),
        "official_cli_invoked": False,
        "runtime_reused": True,
        "runtime": "public/runtime/runtime.js",
        "wasm": "public/runtime/empty.wasm",
        "player": "experiments/complex-cart-celeste2/player-independent/index.html",
        "compiler_manifest": "experiments/complex-cart-celeste2/celeste2-independent.json",
        "compiler": manifest,
    }
    (EXPERIMENT / "independent-player.json").write_text(
        json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    print(f"built no-CLI Celeste 2 player: {PLAYER / 'index.html'}")
    print(f"payload: {len(PAYLOAD.read_bytes())} bytes {result['payload_sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
