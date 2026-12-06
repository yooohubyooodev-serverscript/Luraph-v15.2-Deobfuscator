# How it works

This describes what the code in this repo actually does — `deob.js`, `src/` and `core/`.

---

## 1. Detection comes first

`src/detect.js` holds a few plugins and scores them:

- **Luraph** — if the first 500 bytes contain `This file was protected using Luraph Obfuscator vX.Y`
  it scores 1.00 (v15.2), 0.95 (other v15 builds) or 0.30 (older generations).
  Without a header it scans the first 64 KB for `return setmetatable({` and checks whether that chunk
  contains the VM shape `[n]=bit32.x` or the string `LPH` — if so, 0.85.
- **Luarmor whitelist client** — counts eight signatures (`luarmor.net`, `luraph_runtime1(`,
  `Kick("[Luarmor]`, ...). Four or more hits score 1.00.
- Below 0.50 nothing is claimed: the file is treated as unknown and only traced.

The plugin also decides the route: a Luarmor client is not devirtualized, because its payload only
exists after a live auth handshake.

## 2. Outer layer: instrument, then run in a sandbox

`src/vmmap.js` parses the file into an AST (via `bin/luau-ast`), finds the VM **dispatch loop** and the
**closure makers**, and inserts instrumentation that does not change behaviour. `src/harness.js` then runs
the instrumented file inside `runtime/envlog.luau`, a sandbox that imitates just enough Roblox for the
script to run (**no real network, no real game**), and prints results on stdout as lines starting with
a `\0` and tagged with a per-run nonce.

`src/driver.js` loops:

1. run, read the output;
2. if an anti-tamper signal appears (`TRIGGER <id>`), disable that function and run again —
   and if disabling it made the script go *less* far, revert to the previous run
   (completeness is never traded for correctness);
3. if the script `loadstring`s a new VM chunk, capture it (`.chunk_*.luau`), instrument it too, and
   run again (bounded by `--max-runs`);
4. collect protos, strings, written files and other behaviour.

## 3. Lifting (the Python side)

`src/parallel.js` hands the job to `core/` and **races several candidates** (PyPy when present plus CPython
with different fixed hash seeds), because lifting really does depend on hash order. It keeps the candidate
with the fewest unlifted blocks, then the most functions, and stops early if one reaches zero.

Inside `core/`:

| Step | Files | What happens |
|---|---|---|
| Decode instructions | `lexer.py`, `ir.py` | VM bytecode becomes IR |
| Walk values | `luasym.py` | SCCP-style walk; unknown constants are requested live over IPC from the still-running sandbox and decrypted there |
| Structure | `structure.py`, `loops.py` | basic blocks become a CFG, dominators find loops, output becomes `if` / `while` / `for`, unreachable blocks are pruned |
| Variables | `variables.py`, `names.py` | registers are merged into variables with SSA webs; names are inferred from the APIs being called |
| Emit code | `codegen.py`, `backend.py`, `idioms.py` | Luau is generated, functions become `local function`, output is made idiomatic |
| Polish | `src/tidy.js` | whitespace/indentation plus a real parse check |

## 4. Failure is loud, never silent

After lifting, `src/driver.js` counts how many times the result calls `nil`. If the output is broken
past a threshold, that result is **discarded** and a behaviour trace is written instead — better than
shipping code that looks usable but is wrong.

In the same spirit, blocks the lifter cannot handle become `error("devirt: ...")` markers instead of guesses.

## 5. Protocol constants

`protocol.json` is the single place for values that Node, Python and Luau must agree on:
the chunk-key hash parameters (`h*31+b` over latin-1 bytes, 4096-byte stride), the nonce length (8 bytes),
heartbeat/stall timings, and the marker names (`PROTOS`, `CHUNK`, `TRIGGER`, ...).

`runtime/envlog.luau` carries the same values inline in its `local PROTO = {...}` line (needed for
standalone Studio runs). Both harness builders overwrite that line from `protocol.json` on every run,
so change values there only.

## 6. Tuning knobs

All optional:

| Variable | Side | Effect |
|---|---|---|
| `PYTHON_BIN` | Node | Python command to spawn |
| `DEOB_PYPY` | Node | path to PyPy |
| `DEOB_PY_CANDIDATES` | Node | which candidates race |
| `DEOB_FAST` | Node | run only the first candidate |
| `DEOB_KEEP_CFG` | Node | keep the Python stage's input files |
| `DEOB_RAW` | Node | save the sandbox's raw output |
| `DEOB_SPIN_CHECKS` | Node | spin-watchdog check count (default 64) |
| `DEVIRT_ROOT_SEQ` / `DEVIRT_ALL_FROM` | Python | where lifting starts, and whether detached closures from there are lifted |
| `DEVIRT_EXTRA_SEQS` | Python | additional protos from other VM groups (comma separated) |
| `DEVIRT_FULL_ROUNDS` | Python | always run full constant-collection rounds |
| `DEVIRT_BLOCK_STALL` / `DEVIRT_ROUND_BUDGET` | Python | stop after N rounds without progress / wall-clock cap in seconds |
| `DEVIRT_WALK_LIMIT` | Python | walk budget per function |
| `DEVIRT_NO_NAMES` | Python | skip name inference |
| `DEVIRT_LOADERS` | Python | also lift loader / VM-constructor protos |
| `DEVIRT_DEBUG`, `DEVIRT_ERRS`, `DEVIRT_TB`, `DEVIRT_TIMING`, `DEVIRT_REQS`, `DEVIRT_BLOCKS` | Python | progressively more logging |
| `DEOB_NO_SERVE`, `DEOB_NO_FETCH` | Python | disable the long-lived serve harness / live constant fetching |

## 7. Why some scripts stay unreadable

- **A VM inside a VM** — when the program keeps all logic in the inner interpreter, the lift only reaches
  the code that *calls* the interpreter, not the interpreter itself.
- **Auth-gated loaders** — content is delivered only after a live handshake; without a key there is nothing
  to decrypt.
- **Wall-clock traps** — anti-tamper checks that depend on real time can stall or truncate a sandboxed run.
