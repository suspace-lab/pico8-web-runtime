#!/usr/bin/env python3
"""Create deterministic JSON and Markdown inventories of PICO-8 exports."""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import shutil
import subprocess
from pathlib import Path


JSON_NAME = "export-inventory.json"
MARKDOWN_NAME = "export-inventory.md"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def describe_file(path: Path, use_file_command: bool) -> tuple[str, str]:
    fallback_mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    if not use_file_command:
        return fallback_mime, "file(1) unavailable or disabled"

    try:
        mime = subprocess.run(
            ["file", "-b", "--mime-type", "--", str(path)],
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout.strip()
        description = subprocess.run(
            ["file", "-b", "--", str(path)],
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return fallback_mime, "file(1) failed"
    return mime or fallback_mime, description or "unknown"


def render_markdown(report: dict) -> str:
    lines = [
        "# Export file inventory",
        "",
        f"- Root: `{report['root']}`",
        f"- Files: {report['file_count']}",
        f"- Total bytes: {report['total_size']}",
        "",
        "| Sample | Relative path | Size | SHA-256 | MIME | file(1) description |",
        "|---|---|---:|---|---|---|",
    ]
    for entry in report["files"]:
        sample = entry["sample"].replace("|", "\\|")
        relative = entry["path"].replace("|", "\\|")
        mime = entry["mime"].replace("|", "\\|")
        description = entry["description"].replace("|", "\\|").replace("\n", " ")
        lines.append(
            f"| {sample} | `{relative}` | {entry['size']} | `{entry['sha256']}` | "
            f"{mime} | {description} |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Recursively inventory export files as deterministic JSON and Markdown."
    )
    parser.add_argument("root", nargs="?", default="exports", help="exports root (default: exports)")
    parser.add_argument(
        "-o",
        "--output-dir",
        required=True,
        help=f"directory for {JSON_NAME} and {MARKDOWN_NAME}",
    )
    parser.add_argument("--no-file", action="store_true", help="do not invoke file(1)")
    args = parser.parse_args()

    root = Path(args.root)
    if not root.is_dir():
        parser.error(f"not a directory: {root}")
    output_dir = Path(args.output_dir)
    json_path = output_dir / JSON_NAME
    markdown_path = output_dir / MARKDOWN_NAME
    excluded = {json_path.resolve(), markdown_path.resolve()}
    use_file_command = not args.no_file and shutil.which("file") is not None

    entries = []
    paths = sorted((path for path in root.rglob("*") if path.is_file()), key=lambda p: p.as_posix())
    for path in paths:
        if path.resolve() in excluded:
            continue
        relative = path.relative_to(root).as_posix()
        parts = Path(relative).parts
        mime, description = describe_file(path, use_file_command)
        entries.append(
            {
                "sample": parts[0] if len(parts) > 1 else ".",
                "path": relative,
                "size": path.stat().st_size,
                "sha256": sha256_file(path),
                "mime": mime,
                "description": description,
            }
        )

    report = {
        "schema_version": 1,
        "root": root.as_posix(),
        "file_command_used": use_file_command,
        "file_count": len(entries),
        "total_size": sum(entry["size"] for entry in entries),
        "files": entries,
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    json_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    markdown_path.write_text(render_markdown(report), encoding="utf-8")
    print(f"wrote {json_path} and {markdown_path} ({len(entries)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
