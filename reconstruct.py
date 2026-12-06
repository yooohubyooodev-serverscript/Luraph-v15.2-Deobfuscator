#!/usr/bin/env python3
"""Reorganize a lifted (deobfuscated) Luraph output file.

The lifter dumps everything into one block: payload functions, top-level
code, and no overview of what is inside. This tool rewrites the result
into a structured, navigable file:

  1. a metadata header (sizes, counts, provenance)
  2. a function index (creation order, line ranges, sizes)
  3. the program code, split into clearly bannered sections
  4. a recovered-strings appendix (deduped, from the .strings.txt artifact)

The output stays valid Lua. Original code text is never modified, only
annotated.

Usage:
  python3 reconstruct.py <lifted.lua> [-o organized.lua]
                         [--strings strings.txt] [--meta k=v ...]
"""

import argparse
import os
import re
import sys

FUNC_MARKER_RE = re.compile(r"^--\s*function created (\d+)-th by the script at run time\s*$")
FUNC_DEF_RE = re.compile(r"^(?:local\s+)?function\b")
END_RE = re.compile(r"^end\b")
STRINGS_LINE_RE = re.compile(r'^"(.*)"\s*$')
STRINGS_MAX = 300
STRINGS_MAX_LEN = 160


def split_sections(lines):
    """Walk top-level structure: function blocks, marker comments, main body."""
    sections = []
    depth = 0
    cur = None  # (kind, start, name)
    pending_marker = None

    for i, line in enumerate(lines):
        stripped = line.strip()
        m = FUNC_MARKER_RE.match(line)
        if depth == 0 and m:
            pending_marker = int(m.group(1))
            continue
        if depth == 0 and FUNC_DEF_RE.match(line):
            name = ""
            nm = re.match(r"^(?:local\s+)?function\s+([\w.:]+)", line)
            if nm:
                name = nm.group(1)
            cur = {"kind": "function", "start": i, "end": None,
                   "order": pending_marker, "name": name}
            pending_marker = None
            depth += 1
            continue
        if depth > 0 and END_RE.match(line):
            depth -= 1
            if depth == 0 and cur is not None:
                cur["end"] = i
                sections.append(cur)
                cur = None
            continue

    main_start = None
    if sections:
        last = sections[-1]["end"]
        for i in range(last + 1, len(lines)):
            if lines[i].strip():
                main_start = i
                break
    else:
        for i, line in enumerate(lines):
            if line.strip() and not line.startswith("--"):
                main_start = i
                break
    if main_start is not None:
        sections.append({"kind": "main", "start": main_start, "end": len(lines) - 1,
                         "order": None, "name": "(main chunk body)"})
    return sections


def banner(title, width=72):
    return ["-- " + "=" * width, "-- " + title, "-- " + "=" * width]


def build_index(lines, sections):
    out = banner("FUNCTION INDEX (in script creation order)")
    out.append("--")
    funcs = [s for s in sections if s["kind"] == "function"]
    mains = [s for s in sections if s["kind"] == "main"]
    if not funcs:
        out.append("--   (no payload functions recovered)")
    for s in funcs:
        n = s["end"] - s["start"] + 1
        order = f"created {s['order']}-th" if s["order"] is not None else "order unknown"
        out.append(f"--   payload_fn  {s['name']:<28} lines {s['start'] + 1}-{s['end'] + 1:<6} ({n} lines, {order})")
    for s in mains:
        out.append(f"--   main chunk body              lines {s['start'] + 1}-{s['end'] + 1}")
    out.append("--")
    return out


def load_strings(path):
    if not path or not os.path.exists(path):
        return None
    seen = set()
    strings = []
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.rstrip("\n")
            m = STRINGS_LINE_RE.match(line)
            if not m:
                continue
            s = m.group(1)
            if s in seen:
                continue
            seen.add(s)
            strings.append(s)
    return strings


def strings_appendix(strings):
    out = banner(f"RECOVERED STRINGS ({len(strings)} unique)")
    out.append("--")
    if not strings:
        out.append("--   (none)")
        return out
    long_count = 0
    shown = 0
    for s in strings:
        if len(s) > STRINGS_MAX_LEN:
            long_count += 1
            continue
        if shown >= STRINGS_MAX:
            break
        out.append(f"--   {s}")
        shown += 1
    if shown < len(strings) - long_count:
        out.append(f"--   ... ({len(strings) - long_count - shown} more, see the .strings.txt artifact)")
    if long_count:
        out.append(f"--   ({long_count} long strings omitted; see the .strings.txt artifact)")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("-o", "--output")
    ap.add_argument("--strings", default=None)
    ap.add_argument("--meta", action="append", default=[])
    args = ap.parse_args()

    with open(args.input, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()
    lines = text.split("\n")
    sections = split_sections(lines)

    out = banner("DEOBFUSCATED OUTPUT - REORGANIZED")
    out.append("--")
    size = os.path.getsize(args.input)
    nfuncs = sum(1 for s in sections if s["kind"] == "function")
    out.append(f"--   source result : {os.path.basename(args.input)} ({size} bytes, {len(lines)} lines)")
    out.append(f"--   payload funcs : {nfuncs}")
    for meta in args.meta:
        out.append(f"--   {meta}")
    out.append("--")
    out.extend(build_index(lines, sections))

    body = []
    func_starts = {s["start"]: s for s in sections if s["kind"] == "function"}
    main_starts = {s["start"]: s for s in sections if s["kind"] == "main"}
    for i, line in enumerate(lines):
        if i in func_starts:
            s = func_starts[i]
            order = f" (created {s['order']}-th by the script at run time)" if s["order"] is not None else ""
            body.extend(banner(f"FUNCTION {s['name']}{order}"))
            body.append("")
            body.append(line)
            continue
        if i in main_starts:
            body.extend(banner("MAIN CHUNK BODY (top-level code)"))
            body.append("")
            body.append(line)
            continue
        body.append(line)

    out.extend(body)

    strings = load_strings(args.strings)
    if strings is not None:
        out.append("")
        out.extend(strings_appendix(strings))

    out_path = args.output or re.sub(r"\.lua$", "", args.input) + ".reorganized.lua"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print(f"reorganized -> {out_path} ({nfuncs} functions, {len(lines)} lines)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
