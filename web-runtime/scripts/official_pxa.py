#!/usr/bin/env python3
"""PXA encoders and the verified PICO-8 v0.2.7 tiny-ROM selection rule.

``compress_pxa`` is an independent Python port of Zepto8 ``src/pico8/code.cpp`` at commit
``b2929a4fe31e5765ef66d7794edd11086b9638b4`` (WTFPL-2.0).  Zepto8 is a
public implementation, not the proprietary PICO-8 source.  Official-v0.2.7
byte identity must not be inferred from that provenance.

``compress_official_pxa`` is a clean Python translation of the PXA snippets
published by PICO-8 author Joseph White / Lexaloffle Games LLP for v0.2.4c.
Those snippets are MIT licensed.  The repository separately verifies the port
against locally generated, licensed PICO-8 v0.2.7 oracle fixtures; the public
snippet is not treated as evidence that later versions are unchanged.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import inf


PXA_HEADER = b"\x00pxa"
ZEPTO8_COMMIT = "b2929a4fe31e5765ef66d7794edd11086b9638b4"
ZEPTO8_SOURCE = "src/pico8/code.cpp"
COMPRESS_BITS = (4, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 8)
OFFICIAL_HASH_BUCKETS = 4096
OFFICIAL_MAX_OFFSET = 32767


@dataclass(frozen=True)
class OfficialMatch:
    """One match selected by PICO-8 v0.2.7's local hash matcher.

    This helper is a clean-room translation of the observable arm64 control
    flow in ``_pxa_build_hash_lookup`` and ``_pxa_find_repeatable_block``.  It
    does not establish that the surrounding compressor is byte exact.
    """

    length: int
    offset: int
    score: int


def official_hash(data: bytes, position: int) -> int:
    """Return the v0.2.7 PXA three-byte hash at *position*."""
    return (
        7 * data[position]
        + 0x5DF * data[position + 1]
        + 0xA05 * data[position + 2]
    ) & (OFFICIAL_HASH_BUCKETS - 1)


def build_official_hash_lookup(data: bytes) -> tuple[tuple[int, ...], ...]:
    """Build the official match lookup, preserving ascending insertion order."""
    buckets: list[list[int]] = [[] for _ in range(OFFICIAL_HASH_BUCKETS)]
    for position in range(max(0, len(data) - 2)):
        buckets[official_hash(data, position)].append(position)
    return tuple(tuple(bucket) for bucket in buckets)


def find_official_match(
    data: bytes,
    position: int,
    end: int | None = None,
    lookup: tuple[tuple[int, ...], ...] | None = None,
) -> OfficialMatch | None:
    """Replicate PICO-8 v0.2.7's local repeatable-block selection.

    Candidates in the same three-byte bucket are visited from oldest to
    newest.  Overlap is allowed, so a candidate can encode a periodic run
    longer than its backward offset.  Strict score improvement means the
    oldest candidate wins score ties.
    """
    if end is None:
        end = len(data)
    if not 0 <= position <= end <= len(data):
        raise ValueError("invalid PXA match range")
    if end - position < 3:
        return None
    if lookup is None:
        lookup = build_official_hash_lookup(data)

    best: OfficialMatch | None = None
    for candidate in lookup[official_hash(data, position)]:
        if candidate >= position:
            break
        offset = position - candidate
        if offset > OFFICIAL_MAX_OFFSET:
            continue

        length = 0
        while position + length < end:
            source = candidate + (length % offset)
            if data[position + length] != data[source]:
                break
            length += 1
        if length < 3:
            continue

        distance_chunks = max(1, (offset.bit_length() + 4) // 5)
        bit_cost = 5 * distance_chunks + min(distance_chunks, 2) + 4
        score = (length * 256) // bit_cost
        if best is None or score > best.score:
            best = OfficialMatch(length=length, offset=offset, score=score)
    return best


class BitWriter:
    def __init__(self, prefix: bytes) -> None:
        self.data = bytearray(prefix)
        self.position = len(prefix) * 8

    def write(self, count: int, value: int) -> None:
        for shift in range(count):
            byte_index = self.position >> 3
            if byte_index == len(self.data):
                self.data.append(0)
            mask = 1 << (self.position & 7)
            self.data[byte_index] &= ~mask
            if (value >> shift) & 1:
                self.data[byte_index] |= mask
            self.position += 1

    def snapshot(self) -> tuple[bytes, int]:
        return bytes(self.data), self.position

    def restore(self, snapshot: tuple[bytes, int]) -> None:
        data, position = snapshot
        self.data = bytearray(data)
        self.position = position

    @property
    def byte_position(self) -> int:
        """Match the C writer's ``dest_pos`` (the current byte index)."""
        return self.position >> 3


class MoveToFront:
    def __init__(self) -> None:
        self.state = list(range(256))
        self.operations: list[int] = []

    def reset(self) -> None:
        self.state[:] = range(256)
        self.operations.clear()

    def find(self, value: int) -> int:
        return self.state.index(value)

    def get(self, index: int) -> int:
        value = self.state.pop(index)
        self.state.insert(0, value)
        return value

    def push(self, value: int) -> int:
        index = self.find(value)
        self.get(index)
        self.operations.append(index)
        return index

    def pop(self) -> None:
        index = self.operations.pop()
        value = self.state.pop(0)
        self.state.insert(index, value)


@dataclass
class GraphNode:
    length: int = 0
    offset: int = 0
    weight: float = inf
    next: int = -1
    prev: int = -1
    min_start: int = 0
    max_start: int = 0
    min_sum: int = 0
    max_sum: int = 0


class CompressionGraph:
    def __init__(self, length: int) -> None:
        self.nodes = [GraphNode() for _ in range(length + 1)]
        self.nodes[0].weight = 0

    def add(self, start: int, length: int, offset: int, cost: int) -> None:
        target = self.nodes[start + length]
        weight = self.nodes[start].weight + cost
        if weight < target.weight:
            target.weight = weight
            target.prev = start
            target.length = length
            target.offset = offset

    def compute_path(self) -> None:
        index = len(self.nodes) - 1
        while True:
            previous = self.nodes[index].prev
            if previous < 0:
                break
            self.nodes[previous].next = index
            index = previous


def suffix_array(data: bytes) -> list[int]:
    """Build a deterministic suffix array with prefix doubling."""
    length = len(data)
    order = list(range(length))
    ranks = list(data)
    step = 1
    while step < length:
        order.sort(key=lambda index: (ranks[index], ranks[index + step] if index + step < length else -1))
        next_ranks = [0] * length
        rank = 0
        next_ranks[order[0]] = 0
        for position in range(1, length):
            left = order[position - 1]
            right = order[position]
            left_key = (ranks[left], ranks[left + step] if left + step < length else -1)
            right_key = (ranks[right], ranks[right + step] if right + step < length else -1)
            if left_key != right_key:
                rank += 1
            next_ranks[right] = rank
        ranks = next_ranks
        if rank == length - 1:
            break
        step *= 2
    return order


def lcp_array(data: bytes, order: list[int]) -> tuple[list[int], list[int]]:
    """Return inverse suffix ranks and LCP where lcp[r] compares SA[r-1], SA[r]."""
    length = len(data)
    inverse = [0] * length
    for rank, index in enumerate(order):
        inverse[index] = rank
    lcp = [0] * (length + 1)
    common = 0
    for index in range(length):
        rank = inverse[index]
        if rank == 0:
            continue
        previous = order[rank - 1]
        while index + common < length and previous + common < length and data[index + common] == data[previous + common]:
            common += 1
        lcp[rank] = common
        if common:
            common -= 1
    return inverse, lcp


def _restore_mtf_for_node(mtf: MoveToFront, graph: CompressionGraph, data: bytes, index: int) -> None:
    previous = graph.nodes[index].prev
    if index == previous + 1:
        return
    path: list[int] = []
    left = index
    right = index
    while True:
        if left > right:
            path.append(left)
            left = graph.nodes[left].prev
        elif right == index or right == graph.nodes[right].prev + 1:
            mtf.pop()
            right -= 1
        else:
            right = graph.nodes[right].prev
        if left == right:
            break
    while path:
        target = path.pop()
        if target == left + 1:
            mtf.push(data[left])
        left = target


def compress_pxa(data: bytes, *, fast: bool = False) -> bytes:
    """Encode *data* as a PXA block using the Zepto8 graph strategy."""
    if len(data) >= 0x10000:
        raise ValueError("PXA decoded length must fit in 16 bits")
    if not data:
        return PXA_HEADER + b"\x00\x00\x00\x08"

    graph = CompressionGraph(len(data))
    order = suffix_array(data)
    inverse, lcp = lcp_array(data, order)
    mtf = MoveToFront()

    stats_cost = [0] * 256
    stats_count = [0] * 256
    for value in data:
        index = mtf.find(value)
        mtf.get(index)
        stats_cost[value] += 20 * COMPRESS_BITS[index >> 4] - 20
        stats_count[value] += 1
    mtf.reset()

    for index in range(len(data)):
        _restore_mtf_for_node(mtf, graph, data, index)

        if index > 0:
            current = graph.nodes[index]
            previous = graph.nodes[current.prev]
            delta = int(current.weight - previous.weight) - 80 * (index - current.prev)

            max_sum = previous.max_sum + delta
            current.max_start = previous.max_start if max_sum > 0 else index
            current.max_sum = max(0, max_sum)

            min_sum = previous.min_sum + delta
            current.min_start = previous.min_start if min_sum < 0 else index
            current.min_sum = min(0, min_sum)

            if current.min_sum < -210:
                current.max_sum = 0
            if current.max_sum >= 160 and index + 1 < len(data):
                count = index + 1 - current.max_start
                graph.add(current.max_start, count, -1, 210 + 80 * count + 1000 // count)

        mtf_index = mtf.push(data[index])
        graph.add(index, 1, -1, 20 * COMPRESS_BITS[mtf_index >> 4] - 20)

        start = inverse[index]
        left = start
        right = start
        next_left_length = lcp[left]
        next_right_length = lcp[right + 1]
        done_1024 = False
        done_32 = False

        while next_left_length >= 3 or next_right_length >= 3:
            if next_left_length > next_right_length:
                current_length = next_left_length
                left -= 1
                suffix = left
                next_left_length = min(next_left_length, lcp[left])
            else:
                current_length = next_right_length
                right += 1
                suffix = right
                next_right_length = min(next_right_length, lcp[right + 1])

            if fast and right - left > 100:
                break
            match_index = order[suffix]
            if match_index + 32768 < index or match_index >= index:
                continue

            offset = index - match_index
            cost = 110
            if offset > 1024:
                if done_1024:
                    continue
                done_1024 = True
                cost = 200
            elif offset > 32:
                if done_32:
                    continue
                done_32 = True
                done_1024 = True
                cost = 160

            minimum_length = max(current_length - 7, 3)
            for match_length in range(current_length, minimum_length - 1, -1):
                graph.add(index, match_length, offset, cost + ((match_length - 3) // 7) * 30)
            if offset <= 32:
                break

    graph.compute_path()
    prefix = PXA_HEADER + len(data).to_bytes(2, "big") + b"\x00\x00"
    writer = BitWriter(prefix)
    mtf.reset()
    index = 0
    while graph.nodes[index].next >= 0:
        target_index = graph.nodes[index].next
        transition = graph.nodes[target_index]
        if transition.length == 1:
            mtf_index = mtf.find(data[index])
            bits = COMPRESS_BITS[mtf_index >> 4]
            writer.write(bits - 2, (1 << (bits - 3)) - 1)
            writer.write(bits, mtf_index - (1 << bits) + 16)
            mtf.get(mtf_index)
        elif transition.offset == -1:
            writer.write(13, 0x2)
            for value in data[index:target_index]:
                writer.write(8, value)
            writer.write(8, 0)
        else:
            length_value = transition.length - 3
            offset_value = transition.offset - 1
            if offset_value < 32:
                writer.write(8, 0x6 | (offset_value << 3))
            elif offset_value < 1024:
                writer.write(13, 0x2 | (offset_value << 3))
            else:
                writer.write(17, offset_value << 2)
            while length_value >= 0:
                writer.write(3, min(length_value, 7))
                length_value -= 7
        index = target_index

    encoded_length = (writer.position + 7) // 8
    writer.data[6:8] = encoded_length.to_bytes(2, "big")
    return bytes(writer.data[:encoded_length])


def _write_official_literal(writer: BitWriter, mtf: MoveToFront, value: int) -> None:
    mtf_index = mtf.find(value)
    bits = COMPRESS_BITS[mtf_index >> 4]
    writer.write(bits - 2, (1 << (bits - 3)) - 1)
    writer.write(bits, mtf_index - (1 << bits) + 16)
    mtf.get(mtf_index)


def _write_official_reference(writer: BitWriter, length: int, offset: int) -> None:
    length_value = length - 3
    offset_value = offset - 1
    if offset_value < 32:
        writer.write(8, 0x6 | (offset_value << 3))
    elif offset_value < 1024:
        writer.write(13, 0x2 | (offset_value << 3))
    else:
        writer.write(17, offset_value << 2)
    while length_value >= 0:
        writer.write(3, min(length_value, 7))
        length_value -= 7


def _write_official_raw_header(writer: BitWriter) -> None:
    writer.write(13, 0x2)


def compress_official_pxa(data: bytes) -> bytes:
    """Encode using the published official algorithm, without raw fallback.

    The implementation follows Lexaloffle's MIT-licensed v0.2.4c snippets and
    is required to pass byte-for-byte v0.2.7 oracle fixtures before callers
    describe it as v0.2.7 exact.
    """
    if len(data) >= 0x10000:
        raise ValueError("PXA decoded length must fit in 16 bits")
    if not data:
        return b""

    lookup = build_official_hash_lookup(data)
    prefix = PXA_HEADER + len(data).to_bytes(2, "big") + b"\x00\x00"
    writer = BitWriter(prefix)
    mtf = MoveToFront()
    position = 0

    raw_source_origin = 0
    raw_source_position = 0
    raw_destination_position = writer.byte_position
    raw_header_snapshot = writer.snapshot()
    raw_block_snapshot = writer.snapshot()
    mtf_backup = list(mtf.state)
    stored_last_segment_as_raw = False

    while position < len(data):
        match = find_official_match(data, position, lookup=lookup)
        value = data[position]
        mtf_index = mtf.find(value)
        literal_bits = 2 * COMPRESS_BITS[mtf_index >> 4] - 2
        literal_score = 256 // literal_bits

        use_match = match is not None and match.score > literal_score
        if use_match and match is not None and match.score < 128:
            lookahead_threshold = (match.score * 6) // 5
            for distance in (1, 2):
                future = find_official_match(data, position + distance, lookup=lookup)
                if future is not None and future.score > lookahead_threshold:
                    use_match = False
                    break

        if use_match and match is not None:
            _write_official_reference(writer, match.length, match.offset)
            position += match.length
        else:
            _write_official_literal(writer, mtf, value)
            position += 1

        if writer.byte_position - raw_destination_position >= 32 or position == len(data):
            compressed_size = writer.byte_position - raw_destination_position
            raw_size = position - raw_source_position
            margin = 3 if raw_source_origin == raw_source_position else 0

            if compressed_size > raw_size + margin:
                if not stored_last_segment_as_raw:
                    writer.restore(raw_header_snapshot)
                    _write_official_raw_header(writer)
                else:
                    writer.restore(raw_block_snapshot)
                    writer.position -= 8  # overwrite the previous zero terminator

                for raw_value in data[raw_source_position:position]:
                    writer.write(8, raw_value)
                writer.write(8, 0)
                stored_last_segment_as_raw = True
                mtf.state[:] = mtf_backup
            else:
                stored_last_segment_as_raw = False
                raw_source_origin = position
                mtf_backup = list(mtf.state)

            raw_destination_position = writer.byte_position
            raw_source_position = position
            raw_block_snapshot = writer.snapshot()
            if not stored_last_segment_as_raw:
                raw_header_snapshot = raw_block_snapshot

    while writer.position & 7:
        writer.write(1, 0)
    encoded_length = writer.byte_position
    writer.data[6:8] = encoded_length.to_bytes(2, "big")
    return bytes(writer.data[:encoded_length])


def encode_tiny_rom(data: bytes) -> bytes:
    """Choose PXA on ties, matching the observed official tiny-ROM rule."""
    compressed = compress_official_pxa(data)
    return compressed if len(compressed) <= len(data) else data
