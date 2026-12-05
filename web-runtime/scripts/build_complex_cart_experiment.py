#!/usr/bin/env python3
"""Build a shared-runtime browser player for the downloaded Celeste 2 cart."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import sys

from extract_cart_payload import parse_export


ROOT = Path(__file__).resolve().parent.parent
EXPERIMENT = ROOT / "experiments" / "complex-cart-celeste2"
EXPORT = EXPERIMENT / "export"
PLAYER = EXPERIMENT / "player"
PUBLIC_RUNTIME = ROOT / "public" / "runtime" / "runtime.js"
PUBLIC_WASM = ROOT / "public" / "runtime" / "empty.wasm"

CONTROLS = r'''
<style>
  #research-controls { position:fixed;z-index:9999;top:12px;right:12px;width:390px;padding:10px;border:1px solid #53617b;border-radius:8px;background:rgba(9,11,16,.94);color:#e9edf7;font:12px ui-monospace,SFMono-Regular,Menlo,monospace; }
  #research-controls button { border:1px solid #53617b;border-radius:5px;background:#253047;color:#fff;padding:7px 9px;font:inherit;cursor:pointer; }
  #research-status { display:block;margin:5px 0;color:#79d8ff; }
  #research-log { max-height:180px;margin:0;overflow:auto;white-space:pre-wrap;color:#b9f5c8;font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; }
</style>
<aside id="research-controls">
  <button type="button" data-testid="restart" onclick="if(window.Module&&typeof Module.pico8Reset==='function'){Module.pico8Reset();document.querySelector('#research-log').textContent+='restart requested\n';}">Restart</button>
  <button type="button" data-testid="press-x" onclick="if(window.pico8_buttons){pico8_buttons[0]|=0x20;setTimeout(function(){pico8_buttons[0]&=~0x20;},250);document.querySelector('#research-log').textContent+='PICO-8 X held for 250ms\n';}">PICO-8 X</button>
  <span id="research-status" data-testid="status">Celeste 2 selected; click the play icon</span>
  <pre id="research-log" data-testid="log"></pre>
</aside>
'''

BOOTSTRAP = r'''(async function loadComplexCart() {
  const logElement = document.querySelector("#research-log");
  const statusElement = document.querySelector("#research-status");
  function log(message) {
    const timestamp = new Date().toISOString().slice(11, 23);
    logElement.textContent += `[${timestamp}] ${message}\n`;
    logElement.scrollTop = logElement.scrollHeight;
  }
  window.addEventListener("error", (event) => log(`ERROR ${event.message}`));
  window.addEventListener("unhandledrejection", (event) => log(`REJECTION ${event.reason}`));

  try {
    const [cartResponse, runtimeResponse] = await Promise.all([
      fetch("../celeste2.cart", { cache: "no-store" }),
      fetch("../../../public/runtime/runtime.js"),
    ]);
    if (!cartResponse.ok) throw new Error(`cart HTTP ${cartResponse.status}`);
    if (!runtimeResponse.ok) throw new Error(`runtime HTTP ${runtimeResponse.status}`);
    const bytes = new Uint8Array(await cartResponse.arrayBuffer());
    const runtimeSource = await runtimeResponse.text();
    if (bytes.length !== 0x8000) throw new Error(`payload size ${bytes.length}`);

    const header =
      "var _cartname=[`celeste2-web.p8`];\n" +
      "var _cdpos=0; var iii=0; var ciii=0;\n" +
      `var _cartdat=[${Array.from(bytes).join(",")}];\n`;
    const combinedUrl = URL.createObjectURL(
      new Blob([header, runtimeSource], { type: "application/javascript" }),
    );
    const moduleConfig = window.Module || {};
    moduleConfig.locateFile = (path) =>
      path.endsWith(".wasm")
        ? new URL("../../../public/runtime/empty.wasm", location.href).href
        : path;
    moduleConfig.print = (...values) => {
      console.log(...values);
      const message = values.map(String).join(" ");
      if (/mount_embedded_cart:|run_cart current_filename:|audio_init_webaudio/.test(message)) {
        log(`runtime: ${message}`);
      }
      if (/run_cart current_filename: celeste2-web\.p8/.test(message)) {
        statusElement.textContent = "Celeste 2 running on shared runtime";
      }
    };
    moduleConfig.printErr = (...values) => {
      console.warn(...values);
      log(`warning: ${values.map(String).join(" ")}`);
    };
    window.Module = moduleConfig;
    log(`payload ready: ${bytes.length} bytes; shared runtime URL requested`);

    const script = document.createElement("script");
    script.src = combinedUrl;
    script.async = true;
    script.addEventListener("load", () => {
      URL.revokeObjectURL(combinedUrl);
      log("shared runtime loaded; click official play icon");
    });
    script.addEventListener("error", () => log("ERROR combined runtime failed"));
    document.body.appendChild(script);
  } catch (error) {
    console.error(error);
    log(`ERROR ${error.stack || error.message || String(error)}`);
    statusElement.textContent = "load error";
  }
})();
'''


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> int:
    try:
        export_js_path = EXPORT / "celeste2.js"
        export_html_path = EXPORT / "celeste2.html"
        export_wasm_path = EXPORT / "celeste2.wasm"
        export_js = export_js_path.read_bytes()
        names, payload, offsets = parse_export(export_js)
        if names != ["celeste2-web.p8"]:
            raise ValueError(f"unexpected embedded names: {names}")

        export_runtime = export_js[offsets["runtime_start"] :]
        canonical_runtime = re.sub(
            rb'wasmBinaryFile="celeste2\.wasm"',
            b'wasmBinaryFile="empty.wasm"',
            export_runtime,
            count=1,
        )
        shared_runtime = PUBLIC_RUNTIME.read_bytes()
        if canonical_runtime != shared_runtime:
            raise ValueError("complex-cart runtime differs from the selected shared runtime")
        export_wasm = export_wasm_path.read_bytes()
        shared_wasm = PUBLIC_WASM.read_bytes()
        if export_wasm != shared_wasm:
            raise ValueError("complex-cart WASM differs from the selected shared WASM")

        html = export_html_path.read_text(encoding="utf-8-sig")
        script_marker = 'e.src = "celeste2.js";'
        if html.count(script_marker) != 1:
            raise ValueError("official HTML script marker not found exactly once")
        html = html.replace(script_marker, 'e.src = "bootstrap.js";')
        body_marker = '<body style="padding:0px; margin:0px; background-color:#222; color:#ccc">'
        if html.count(body_marker) != 1:
            raise ValueError("official HTML body marker not found exactly once")
        html = html.replace(body_marker, body_marker + CONTROLS, 1)

        PLAYER.mkdir(parents=True, exist_ok=True)
        index_path = PLAYER / "index.html"
        bootstrap_path = PLAYER / "bootstrap.js"
        cart_path = EXPERIMENT / "celeste2.cart"
        index_path.write_text(html, encoding="utf-8")
        bootstrap_path.write_text(BOOTSTRAP, encoding="utf-8")
        cart_path.write_bytes(payload)

        code_manifest = json.loads((EXPERIMENT / "celeste2-code.json").read_text())
        manifest = {
            "source_cart": "external-carts/celeste2/celeste2-web.p8",
            "source_repository_commit": "f3820ba29c04e63813815c898dac60b18a3a8bd5",
            "official_export_exit_status": 0,
            "cart_name": names[0],
            "payload_size": len(payload),
            "payload_sha256": sha256(payload),
            "decoded_code": {
                "encoding": code_manifest["encoding"],
                "encoded_length": code_manifest["encoded_length"],
                "decoded_length": code_manifest["decoded_length"],
                "decoded_sha256": code_manifest["decoded_sha256"],
            },
            "runtime_reused": True,
            "runtime_sha256": sha256(shared_runtime),
            "wasm_reused": True,
            "wasm_sha256": sha256(shared_wasm),
            "player": "experiments/complex-cart-celeste2/player/index.html",
            "files": {
                "index_sha256": sha256(index_path.read_bytes()),
                "bootstrap_sha256": sha256(bootstrap_path.read_bytes()),
            },
        }
        (EXPERIMENT / "experiment.json").write_text(
            json.dumps(manifest, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )
    except (OSError, UnicodeError, ValueError, KeyError, json.JSONDecodeError) as error:
        print(f"build_complex_cart_experiment.py: {error}", file=sys.stderr)
        return 1

    print(f"built complex-cart shared-runtime player: {PLAYER / 'index.html'}")
    print(f"payload: {len(payload)} bytes {sha256(payload)}")
    print(f"runtime reused: {manifest['runtime_reused']}; wasm reused: {manifest['wasm_reused']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
