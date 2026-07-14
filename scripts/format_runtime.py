#!/usr/bin/env python3
"""Add conservative line breaks to minified JavaScript.

This is deliberately not a complete JavaScript parser or beautifier. It keeps
the input bytes intact and only inserts LF bytes after semicolons that a small
lexical scanner considers JavaScript code. Strings, template literals,
comments, and likely regular-expression literals are left untouched.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
import tempfile


REGEX_PREFIX_BYTES = frozenset(b"([{=,:;!&|?+-*%^~<>")
REGEX_PREFIX_WORDS = frozenset(
    {
        b"await",
        b"case",
        b"delete",
        b"do",
        b"else",
        b"in",
        b"instanceof",
        b"new",
        b"of",
        b"return",
        b"throw",
        b"typeof",
        b"void",
        b"yield",
    }
)


def _is_identifier_byte(value: int) -> bool:
    return (
        ord("a") <= value <= ord("z")
        or ord("A") <= value <= ord("Z")
        or ord("0") <= value <= ord("9")
        or value in (ord("_"), ord("$"))
    )


def _looks_like_regex_start(data: bytes, slash_index: int) -> bool:
    """Use a conservative lexical heuristic to distinguish regex from divide."""
    index = slash_index - 1
    while index >= 0 and data[index] in b" \t\r\n\f\v":
        index -= 1
    if index < 0:
        return True

    previous = data[index]
    if previous in REGEX_PREFIX_BYTES:
        return True
    if _is_identifier_byte(previous):
        end = index + 1
        while index >= 0 and _is_identifier_byte(data[index]):
            index -= 1
        return data[index + 1 : end] in REGEX_PREFIX_WORDS
    return previous == ord("}")


def add_conservative_line_breaks(data: bytes) -> tuple[bytes, int]:
    """Return *data* with safe-looking statement breaks and their count."""
    code, single, double, template, line_comment, block_comment, regex = range(7)
    state = code
    escaped = False
    regex_character_class = False
    output = bytearray()
    inserted = 0

    for index, value in enumerate(data):
        next_value = data[index + 1] if index + 1 < len(data) else None
        output.append(value)

        if state == code:
            if index == 0 and value == ord("#") and next_value == ord("!"):
                state = line_comment
            elif value == ord("'"):
                state = single
                escaped = False
            elif value == ord('"'):
                state = double
                escaped = False
            elif value == ord("`"):
                state = template
                escaped = False
            elif value == ord("/") and next_value == ord("/"):
                state = line_comment
            elif value == ord("/") and next_value == ord("*"):
                state = block_comment
            elif value == ord("/") and _looks_like_regex_start(data, index):
                state = regex
                escaped = False
                regex_character_class = False
            elif value == ord(";"):
                lookahead = index + 1
                while lookahead < len(data) and data[lookahead] in b" \t\f\v":
                    lookahead += 1
                if lookahead >= len(data) or data[lookahead] not in b"\r\n":
                    output.append(ord("\n"))
                    inserted += 1

        elif state == single:
            if escaped:
                escaped = False
            elif value == ord("\\"):
                escaped = True
            elif value == ord("'"):
                state = code

        elif state == double:
            if escaped:
                escaped = False
            elif value == ord("\\"):
                escaped = True
            elif value == ord('"'):
                state = code

        elif state == template:
            if escaped:
                escaped = False
            elif value == ord("\\"):
                escaped = True
            elif value == ord("`"):
                state = code

        elif state == line_comment:
            if value in (ord("\r"), ord("\n")):
                state = code

        elif state == block_comment:
            if value == ord("/") and index > 0 and data[index - 1] == ord("*"):
                state = code

        elif state == regex:
            if escaped:
                escaped = False
            elif value == ord("\\"):
                escaped = True
            elif value == ord("["):
                regex_character_class = True
            elif value == ord("]"):
                regex_character_class = False
            elif value == ord("/") and not regex_character_class:
                state = code
            elif value in (ord("\r"), ord("\n")):
                state = code

    return bytes(output), inserted


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Conservatively add line breaks to a minified JavaScript runtime.",
        epilog=(
            "This is not a full JavaScript syntax beautifier: it only inserts LF "
            "after code semicolons and intentionally leaves ambiguous constructs alone."
        ),
    )
    parser.add_argument("input", type=Path, help="source JavaScript file")
    parser.add_argument("output", type=Path, help="new formatted copy")
    parser.add_argument(
        "--force", action="store_true", help="replace an existing output file"
    )
    parser.add_argument("--quiet", action="store_true", help="suppress success output")
    return parser


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(
        dir=path.parent, prefix=f".{path.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(descriptor, "wb") as temporary:
            temporary.write(data)
            temporary.flush()
            os.fsync(temporary.fileno())
        os.replace(temporary_name, path)
    except BaseException:
        try:
            os.unlink(temporary_name)
        except FileNotFoundError:
            pass
        raise


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    arguments = parser.parse_args(argv)

    try:
        input_path = arguments.input.resolve(strict=True)
    except OSError as error:
        parser.error(f"cannot resolve input {arguments.input}: {error}")

    output_path = arguments.output.resolve(strict=False)
    if input_path == output_path:
        parser.error("input and output must be different files")
    if output_path.exists() and not arguments.force:
        parser.error(f"output already exists: {arguments.output} (use --force to replace it)")

    try:
        source = input_path.read_bytes()
        formatted, inserted = add_conservative_line_breaks(source)
        write_atomic(output_path, formatted)
    except OSError as error:
        print(f"format_runtime.py: error: {error}", file=sys.stderr)
        return 1

    if not arguments.quiet:
        print(f"wrote {output_path} ({inserted} line breaks inserted)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
