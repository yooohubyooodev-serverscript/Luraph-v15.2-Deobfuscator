# Verified results — Luraph v15.2, real script

Everything below was produced by running this tool, not by guessing.

## Input

| | |
|---|---|
| Target | [`StealAnEggg`](https://raw.githubusercontent.com/tienkhanh1/Chilli-Hub-Script/main/StealAnEggg) (public Roblox hub build) |
| Size | 716,164 bytes |
| Header claim | `Luraph Obfuscator v15.1` |
| Detected | `luraph_v15  1.00  Luraph v15.2` |

```bash
node deob.js ../StealAnEggg.lua --detect
# -> luraph_v15  1.00  Luraph v15.2

node deob.js ../StealAnEggg.lua -o ../out.lua --debug --timeout 200 --budget 60
```

## Outer layer

- The script `loadstring`s **1 new VM chunk**; the tool instruments and re-runs it.
- An anti-tamper trap fired through function #5; the tool disabled it and re-ran.
- 13 `Path2D` probe answers were computed (environment divergence avoidance).
- Trace (`--no-devirt`) shows only the anti-tamper shell: `ScreenGui`, `Frame`, `Path2D`,
  `AttributeChanged` listeners on `game` / `workspace` / `Folder` / `HttpService` / `RunService`,
  and a `task.delay(189, ...)`.
- Full devirtualize: **11 functions lifted, 46 blocks unlifted** (expected for v15.2).

## Inner payload

`out.lua.chunk_939969_339868076.luau` — **939,969 bytes**.

Published copy of exactly that file: **<https://pastefy.app/vzLq87RL/raw>**
(published page: <https://pastefy.app/vzLq87RL>) — byte count matches, and it starts with
`return setmetatable({PT=function(q,H)local y,W,u,A=3,H[2]; ...`.

Running it standalone fails with:

```
Script:1: invalid argument #1 to 'readu8' (buffer expected, got nil)
```

That is by design: the chunk is a callable that receives a buffer from the outer layer.
The file itself is still fully analysable.

## What the inner payload contains

| Metric | Value |
|---|---|
| String literals | 7,813 (3,582 unique) |
| Modules (`D("NN_name#n", function() ... end)`) | 49 |
| Menu options (toggles / dropdowns / sliders / buttons / inputs) | 189 |
| Game remotes and required modules | 125 |
| Files written by the script | 20 |
| Long base64 / hex blobs (i.e. still-encoded data) | **0** |

Static analysis of the payload (safe, no execution) also confirmed:

- **no** `ROBLOSECURITY` / `GetAuthTicket` / cookie reading,
- **no** `hookfunction` / `getrawmetatable` / `setreadonly`,
- **yes** a `chillihub.pro` account login form (username + password POSTed to the author's server),
- **yes** periodic telemetry (`userId`, `jobId`, `placeId`, player counts, egg list) to `chillihub.pro`,
- **yes** remote code loading (`loadstring(HttpGet(...))` from GitHub and `api.luarmor.net`).

## Reproducing

```bash
chmod +x bin/luau bin/luau-ast
node deob.js <target>.lua --detect
node deob.js <target>.lua --no-devirt            # fast look
node deob.js <target>.lua -o out.lua --debug     # full pass
ls out.lua*                                       # out.lua, out.lua.chunk_*.luau, *.protos.json
```

Then analyse the `.chunk_*.luau` file — that is where the program is. Even with the remaining VM
interpreter unlifted, its strings, remote names, URLs and file paths are plain text.
