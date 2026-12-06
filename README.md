# Luraph v15 / v15.1 / v15.2 — Deobfuscator

A standalone **defensive analysis tool** that recovers readable Luau from scripts protected by
**Luraph v15 / v15.1 / v15.2** — the VM obfuscator most commonly used on Roblox exploit scripts,
"hubs" and loaders.

> **Why this exists.** Thousands of people run obfuscated Lua every day without knowing what is
> inside. A Luraph script can hide token stealers, Discord-webhook exfiltration, backdoors or
> remote loaders. This tool exists so you can **see what a script actually does before running it**.
> It is a reverse-engineering / malware-analysis tool, not a way to steal anyone's work.

---

## What it does

Luraph compiles a Luau script into an interpreted virtual machine: a flattened dispatch loop,
encrypted in-memory constants and anti-tamper traps that corrupt the bytecode if the environment
looks wrong.

This tool works as a **reverse compiler**:

| Stage | What happens |
|---|---|
| 1. AST hooking | map the VM dispatch and closure makers (`bin/luau-ast`) |
| 2. Sandboxed simulation | run the script offline in `runtime/envlog.luau` — no Roblox, no network |
| 3. Live constant decrypt | query the in-memory VM over IPC to decrypt constants |
| 4. CFG / SSA lifting | rebuild `if`/loops/closures, assign registers |
| 5. Polish & naming | infer local names from Roblox API usage, verify the output compiles |

It also captures the **inner payload** — the chunk the outer VM `loadstring`s at runtime — which
for v15.2 is where the real program lives.

---

## Requirements

- **Node.js 18+**
- **Python 3.10+**
- Linux or Windows (Luau binaries for both are in `bin/`)

No npm dependencies — the entry point is plain Node.

---

## Quick start

```bash
git clone https://github.com/yooohubyooodev-serverscript/Luraph-v15.2-Deobfuscator.git
cd Luraph-v15.2-Deobfuscator

# make the bundled Linux binaries executable (once)
chmod +x bin/luau bin/luau-ast

# 1) just detect the protection
node deob.js target.lua --detect

# 2) fast behaviour trace (~2 s): URLs fetched, remotes fired, webhooks, UI
node deob.js target.lua --no-devirt

# 3) full devirtualization
node deob.js target.lua -o out.lua --debug --timeout 200 --budget 60
```

Output files:

- `out.lua` — lifted source (or behaviour trace in `--no-devirt` mode)
- `out.lua.chunk_<len>_<id>.luau` — the inner payload that the outer VM `loadstring`s *(this is where the program is)*
- `out.lua.protos.json` — captured proto metadata

### Game-locked scripts

Some hubs mix `game.GameId` / `game.PlaceId` into the decryption key. Pass them:

```bash
echo '{"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}' > cfg.json
node deob.js target.lua --cfg-json @cfg.json -o out.lua
```

### Notes

- The input **must** end in `.lua` or `.luau`; otherwise the tool refuses
  (`[!] unsupported extension ... (expected .lua, .luau)`).
- Each command has a soft time budget; `--timeout` and `--budget` control the search.
- If the inner payload errors with `invalid argument #1 to 'readu8' (buffer expected, got nil)`,
  that is expected: the chunk is designed to be called with a buffer that the outer layer creates
  at runtime. Keep the `.chunk_*.luau` file — its strings and code are still readable.

---

## What it recovered on a real v15.2 script

Real run against a protected Roblox hub script (716 KB, detected as `luraph_v15`, confidence 1.00):

- outer VM traced, anti-tamper traps bypassed (`Path2D` probes, `AttributeChanged`),
- inner payload extracted: **939,969 bytes**,
- the payload turned out **not to be encrypted** — 7,813 string literals / 3,582 unique values
  recovered, including every URL, remote name and UI string,
- the recovered program contains **49 modules**, **189 menu options**, **125 game remotes**,
- no hidden base64/hex blobs remained, so nothing was left encoded.

Full write-up: [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md).

### Known limitations (v15.2)

- The inner VM **interpreter** itself (`PT`, `W`, `H`, `ef`, `jf`, `Xf`) is not lifted to pseudocode.
  The program logic around it usually is readable, but a script that keeps its logic inside the
  nested VM will only come out partially.
- v15.2 sometimes emits four VM implementations with 3-level nested closure makers; the lifter can
  leave blocks as `error("devirt: ...")` markers — it fails loud instead of emitting wrong code.
- Luarmor-protected loaders (`api.luarmor.net/files/...`) return a placeholder page unless a valid
  script key is supplied, so they cannot be fetched for analysis without the key.

---

## Project layout

```
deob.js                  entry point (Node)
core/                    Python lifters: lexer, IR, CFG/SSA, codegen, names
core/obfuscators/        per-obfuscator plugins (luraph_v15)
runtime/envlog.luau      offline Roblox/Luau sandbox + env logging
bin/luau, bin/luau-ast   bundled Luau binaries (Linux + Windows)
build_luau.py            helper to (re)build the Luau binaries
luaclean.py              output cleanup / formatting
protocol.json            IPC protocol between Node and the Python stage
SETUP.md, TECHNICAL.md   detailed setup and internals
```

---

## Credits & license

MIT — see [LICENSE](LICENSE).

Based on the MIT-licensed **luraph-v15-deobfuscator** by *ServerDeadd*; maintenance, the bundled
v15.2 plugin and the verified v15.2 inner-payload handling are by
*yooohubyooodev-serverscript*.


# kkso882 

