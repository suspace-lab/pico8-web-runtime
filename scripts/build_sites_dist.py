#!/usr/bin/env python3
"""Prepare the static PICO-8 site for Sites' Worker-compatible archive shape."""

from __future__ import annotations

import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
DIST = ROOT / "dist"

WORKER = """// Static Sites adapter for the PICO-8 Web Runtime.
export default {
  async fetch(request, env) {
    if (!env?.ASSETS || typeof env.ASSETS.fetch !== "function") {
      return new Response("Static asset binding is unavailable", { status: 500 });
    }
    const url = new URL(request.url);
    if (url.pathname === "/") url.pathname = "/ide.html";
    return env.ASSETS.fetch(new Request(url, request));
  },
};
"""


def build() -> Path:
    if not PUBLIC.is_dir():
        raise FileNotFoundError(PUBLIC)
    if DIST.exists():
        shutil.rmtree(DIST)
    assets = DIST / "assets"
    server = DIST / "server"
    shutil.copytree(PUBLIC, assets)
    server.mkdir(parents=True)
    (server / "index.js").write_text(WORKER, encoding="utf-8")
    return DIST


if __name__ == "__main__":
    print(f"sites dist: {build()}")
