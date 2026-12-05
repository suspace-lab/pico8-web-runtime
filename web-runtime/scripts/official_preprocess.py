#!/usr/bin/env python3
"""PICO-8 v0.2.7 preprocessing and token-count compatibility helpers."""

from __future__ import annotations

from pathlib import Path
from typing import Iterable, Protocol

from pico_defs import Language
from pico_process import Source
from pico_tokenize import TokenType, tokenize


FREE_TOKEN_VALUES = frozenset({",", ".", ":", ";", "::", ")", "]", "}", "end", "local", None})
UNARY_NUMBER_PREFIXES = frozenset({"-", "~"})
UNARY_DISALLOWED_PREVIOUS_VALUES = frozenset({")", "]", "}", ";", "end"})


class CodeMappingLike(Protocol):
    idx: int
    src_path: str
    src_code: str
    src_idx: int


def _mapping_returns_from_include(mapping: CodeMappingLike) -> bool:
    """Whether *mapping* resumes a source immediately after ``#include``."""
    source = mapping.src_code
    end = mapping.src_idx
    if end > len(source):
        return False
    line_start = source.rfind("\n", 0, end) + 1
    directive = source[line_start:end].strip()
    return directive.startswith("#include") and (
        len(directive) == len("#include") or directive[len("#include")].isspace()
    )


def add_official_include_separators(
    code: str,
    mappings: Iterable[CodeMappingLike] | None,
) -> str:
    """Add the two extra LFs observed when v0.2.7 returns from an include.

    Shrinko8 already retains the directive line's LF. PICO-8 v0.2.7 inserts
    two more, producing three separator LFs after an included file (in
    addition to any newline already present at the end of that file).
    """
    if not mappings:
        return code
    mapping_list = list(mappings)
    insertions: dict[int, int] = {}
    for mapping_index, mapping in enumerate(mapping_list):
        if not _mapping_returns_from_include(mapping):
            continue
        # Shrinko8's standalone .lua reader drops the file's terminal LF;
        # the official include path preserves it before adding its separator.
        preserve_terminal_lf = False
        if mapping_index > 0:
            included_path = Path(mapping_list[mapping_index - 1].src_path)
            try:
                preserve_terminal_lf = included_path.read_bytes().endswith((b"\n", b"\r"))
            except OSError:
                # The mapped source text is the best available fallback for
                # non-filesystem readers.
                preserve_terminal_lf = mapping_list[mapping_index - 1].src_code.endswith("\n")
        insertions[mapping.idx] = max(insertions.get(mapping.idx, 0), 2 + preserve_terminal_lf)
    for index, count in sorted(insertions.items(), reverse=True):
        code = code[:index] + "\n" * count + code[index:]
    return code


def count_pico8_tokens(code: str) -> tuple[int, list[str]]:
    """Count tokens using the exclusions in PICO-8 v0.2.7 ``_count_tokens``."""
    tokens, errors = tokenize(Source("<preprocessed>", code), lang=Language.pico8)
    count = 0
    for index, token in enumerate(tokens):
        if token.value in FREE_TOKEN_VALUES:
            continue
        if (
            token.value in UNARY_NUMBER_PREFIXES
            and index + 1 < len(tokens)
            and tokens[index + 1].type == TokenType.number
            and token.endidx == tokens[index + 1].idx
            and index > 0
            and tokens[index - 1].type not in (TokenType.number, TokenType.string, TokenType.ident)
            and tokens[index - 1].value not in UNARY_DISALLOWED_PREVIOUS_VALUES
        ):
            continue
        count += 1
    return count, [str(error) for error in errors]
