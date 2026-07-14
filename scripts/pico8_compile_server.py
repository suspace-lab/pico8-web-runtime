#!/usr/bin/env python3
"""Small local HTTP API for the no-official-CLI PICO-8 compiler prototype.

The browser sends a JSON object containing base64 encoded .p8/include files.  The
server writes them into a temporary directory, calls the vendored Shrinko8-backed
``compile_p8`` function in-process, and returns the fixed 32 KiB cart payload.  It
never starts the official PICO-8 executable and never writes user source into the
repository.
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
import tempfile
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from compile_p8 import compile_p8  # noqa: E402


def _safe_name(name: str) -> Path:
    """Allow only relative POSIX paths used by .p8 ``#include`` directives."""
    path = PurePosixPath(name)
    if path.is_absolute() or not path.parts or ".." in path.parts:
        raise ValueError(f"unsafe source filename: {name!r}")
    if any(part in ("", ".") for part in path.parts):
        raise ValueError(f"invalid source filename: {name!r}")
    return Path(*path.parts)


class Handler(SimpleHTTPRequestHandler):
    server_version = "pico8-no-cli-compiler/1"

    @property
    def root(self) -> Path:
        return self.server.root  # type: ignore[attr-defined]

    def __init__(self, *args, **kwargs):
        # BaseRequestHandler assigns ``self.server`` inside ``super().__init__``;
        # capture the server argument first so the static directory is available
        # while SimpleHTTPRequestHandler is being initialized.
        server = args[2]
        super().__init__(*args, directory=str(server.root), **kwargs)  # type: ignore[attr-defined]

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def _json(self, status: HTTPStatus, value: object) -> None:
        payload = json.dumps(value, sort_keys=True).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self) -> None:  # noqa: N802
        if urlparse(self.path).path != "/api/compile":
            self._json(HTTPStatus.NOT_FOUND, {"error": "POST /api/compile only"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 16 * 1024 * 1024:
                raise ValueError("request must be between 1 byte and 16 MiB")
            request = json.loads(self.rfile.read(length).decode("utf-8"))
            files = request.get("files")
            if not isinstance(files, dict) or not files:
                raise ValueError("JSON field 'files' must be a non-empty object")
            with tempfile.TemporaryDirectory(prefix="pico8-browser-compile-") as temp:
                source_root = Path(temp)
                written: dict[str, Path] = {}
                for raw_name, encoded in files.items():
                    if not isinstance(raw_name, str) or not isinstance(encoded, str):
                        raise ValueError("files must map names to base64 strings")
                    name = _safe_name(raw_name)
                    target = source_root / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(base64.b64decode(encoded, validate=True))
                    written[raw_name] = target
                requested_main = request.get("main")
                if requested_main is None:
                    candidates = [name for name in written if name.lower().endswith(".p8")]
                    if len(candidates) != 1:
                        raise ValueError("set 'main' when more than one .p8 file is uploaded")
                    requested_main = candidates[0]
                if requested_main not in written:
                    raise ValueError(f"main file not found in files: {requested_main!r}")
                output = source_root / "compiled.cart"
                manifest = compile_p8(
                    written[requested_main],
                    output,
                    force_compress=bool(request.get("force_compress", False)),
                )
                payload = output.read_bytes()
                response = {
                    "payload_base64": base64.b64encode(payload).decode("ascii"),
                    "filename": Path(requested_main).name,
                    "manifest": manifest,
                    "official_cli_invoked": False,
                    "compiler_service": "pico8_compile_server.py",
                }
            self._json(HTTPStatus.OK, response)
        except (OSError, UnicodeError, ValueError, KeyError, json.JSONDecodeError) as error:
            self._json(HTTPStatus.BAD_REQUEST, {"error": str(error)})


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8124)
    parser.add_argument("--root", type=Path, default=ROOT,
                        help="static file root (defaults to this repository)")
    args = parser.parse_args()
    root = args.root.resolve()

    class Server(ThreadingHTTPServer):
        allow_reuse_address = True

    server = Server((args.host, args.port), Handler)
    server.root = root  # type: ignore[attr-defined]
    print(f"serving {root} and POST /api/compile on http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nserver stopped")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
