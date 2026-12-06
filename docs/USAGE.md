# Usage guide — step by step

Written from actual runs against a 716 KB Luraph v15.2 script; the full numbers are in
[`VERIFIED-RESULTS.md`](VERIFIED-RESULTS.md). For how it works inside, see
[`HOW-IT-WORKS.md`](HOW-IT-WORKS.md).

> Use this on code you own or are allowed to review. The point is to find out what is inside
> before you run it.

---

## 0. Prepare

```bash
node --version     # 18 or newer
python --version   # 3.10 or newer
```

There is nothing to install — the Luau binaries are already in `bin/`:

```bash
chmod +x bin/luau bin/luau-ast          # Linux / macOS, once
```

If your Python command is not `python` / `python3`, set `PYTHON_BIN`
(`export PYTHON_BIN=py`, or `set PYTHON_BIN=py` on Windows).
If you have PyPy and want it faster, put it at `pypy/bin/pypy3` (Linux) or `pypy/pypy3.exe` (Windows),
or point at it with `DEOB_PYPY`. Without PyPy it simply uses CPython.

---

## 1. Identify the protection first

```bash
node deob.js target.lua --detect
```

Output is `file<TAB>plugin<TAB>confidence<TAB>label`:

```
StealAnEggg.lua   luraph_v15   1.00   Luraph v15.2
```

Confidence `1.00` means a v15.2 header was found verbatim, `0.95` another v15 build,
`0.85` no header but the VM shape matched.

---

## 2. Fast, safest look at behaviour

```bash
node deob.js target.lua --no-devirt -o trace.lua
```

The script runs inside an offline sandbox and the tool reports what it touched: URLs fetched,
remotes fired, UI built, files written, `loadstring` calls fed from the network.
Use this when you do not need the whole file lifted, or when the script resists lifting.

Add `--strings` to also dump every captured string into a `.strings.txt` file.

---

## 3. Full pass

```bash
node deob.js target.lua -o out.lua --debug --timeout 120 --budget 45
```

- `--debug` is what keeps the intermediate files (chunk, protos) next to the output;
  without it they live in a temporary directory and are removed. Side artifacts
  (`.strings.txt`, `.protos.json`, `.chunk_*.luau`) are still copied next to the final
  result either way.
- `--depth <n>` (default `1`) reprocesses recovered chunks that still detect as an
  obfuscator (a VM inside a VM). `--depth 0` turns this off.
- `--timeout` caps each run in seconds, `--budget` is how long the script may execute inside
  the sandbox. Large scripts need more than the defaults.

What the log should look like:

```
[*] obfuscator: Luraph v15.2 (detected, 1.00)
[*] tracing ... (run 1)
[*] anti-tamper trap reached through function #5; disabling it and re-running
[*] script loadstring'd 1 new VM chunk(s); instrumenting and re-running
[+] result: out.lua
```

---

## 4. Which output file to read

| File | Use it for |
|---|---|
| `out.lua` | the lifted code — read this for logic |
| `out.lua.chunk_<len>_<id>.luau` | **the inner payload**: the real program, strings/URLs/remotes in plain text |
| `out.lua.protos.json` | proto list with sequence numbers — used to choose a payload root |
| `out.lua.strings.txt` | every captured string (with `--strings`) |

Recommended order: open `.chunk_*.luau` to see what the program does, then read `out.lua` for logic.

### Nested VM layers

If a recovered chunk still detects as Luraph, the tool runs the full pipeline on it
automatically (`--depth`) and writes the result as `<chunk>.inner.lua`. A nested chunk
that only executes with call arguments from its parent VM cannot run standalone; the log
says so explicitly, and the parent's `.strings.txt` remains the best view of what that
layer does.

### Module-style files (":...(...)" at the end)

Some Luraph output modes produce a file ending in `):Name(...)` — a VM whose program is
passed in as call arguments by an external loader. The tool flags this shape up front.
If the trace then fails (`invalid argument #1 to 'readu8'`, `'unpack': data string too
short`), nothing was liftable and the log explains why. A lifted result that is only a
few hundred bytes while a `.chunk_*.luau` exists means the outer layer is a shell; read
the chunk instead.

### The payload does not run on its own

```lua
-- running a .chunk_*.luau file directly:
Script:1: invalid argument #1 to 'readu8' (buffer expected, got nil)
```

That is expected: the chunk is a callable waiting for a buffer the outer layer creates.
The file is still fully readable and analysable.

---

## 5. Game-locked scripts

Symptoms: the output is a short shell (~40 functions, `Path2D`, `DescendantAdded`), or the run errors with
something like `invalid argument #1 to 'create' (size out of range)`.

1. Get the universe id from the place id:
   `https://apis.roblox.com/universes/v1/places/<PlaceId>/universe`
2. Write `cfg.json`:
   ```json
   {"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}
   ```
3. Confirm with a fast run: `--no-devirt --cfg-json @cfg.json`.
   `run status: finished` plus real code means the key is right.
4. If too few functions come out, find where the payload starts:

   ```bash
   node deob.js target.lua -o out.lua --debug --devirt-rounds 1 --cfg-json @cfg.json
   python tools/seqs.py out.lua.protos.json            # "runs by seq"
   python tools/findproto.py out.lua.protos.json KnownString
   ```

   The shell occupies the first sequence numbers, then it jumps to the payload — use that number:

   ```bash
   DEVIRT_ROOT_SEQ=48 DEVIRT_ALL_FROM=48 DEVIRT_EXTRA_SEQS=47 \
   node deob.js target.lua -o out.lua --debug --cfg-json @cfg.json --devirt-rounds 4
   ```

   `DEVIRT_EXTRA_SEQS` is for code that lives in a different VM group (for example the UI).

---

## 6. Reading the output correctly

| You see | It means |
|---|---|
| `error("devirt: ...")` | a block that could not be lifted — a marker, not real code |
| `nil`, `(nil).X`, `if nil then` | an unresolved value, **not** dead code — never delete it |
| `payload_fn_N` | a closure no recovered code references (N = creation order) |
| names like `Players`, `localPlayer`, `TweenService` | names inferred from usage — usable, not the author's originals |

---

## 7. Slow or incomplete

| Symptom | Fix |
|---|---|
| `Python not found` | install Python 3.10+ or set `PYTHON_BIN` |
| Want the fastest run | `DEOB_FAST=1` with `--devirt-rounds 1` |
| Want the most complete run | `DEVIRT_BLOCK_STALL=8`, `DEVIRT_ROUND_BUDGET=600`, larger `--timeout`/`--budget` |
| Many `error("devirt: ...")` left | **run it again** — results depend on hash order; one script went from 20 unlifted blocks to 0 on a second run |
| Do not want inferred names | `DEVIRT_NO_NAMES=1` |
| Want to see everything captured | `DEOB_RAW=raw.txt` and re-run |
| `permission denied: bin/luau` | `chmod +x bin/luau bin/luau-ast` |
| Script is an auth-gated / key-gated loader | it cannot be decrypted offline — use `--no-devirt` and read the behaviour |

---

## 8. Many files at once

```bash
node deob.js folder/                 # every .lua/.luau inside
node deob.js a.lua b.lua c.luau      # several files, each into its own output/ folder
```

With several inputs `-o` is ignored, and the tool tells you so.
