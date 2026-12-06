# Luraph v15 / v15.1 / v15.2 — Deobfuscator

A standalone tool that turns Luau scripts locked by **Luraph v15.x** back into readable source.
It exists so you can see what a script actually does **before** you run it.

---

## Before / after — a real run

| | |
|---|---|
| **Protected input** | [`StealAnEggg`](https://raw.githubusercontent.com/tienkhanh1/Chilli-Hub-Script/main/StealAnEggg) — 716,164 bytes, header claims v15.1, detected `luraph_v15 1.00 Luraph v15.2` |
| **Recovered program** | [`pastefy.app/vzLq87RL`](https://pastefy.app/vzLq87RL/raw) — 939,969 bytes of plain Luau |

That "after" file is the **inner payload** the outer VM loads at runtime — the real program.
It is not encrypted a second time, so every URL, remote name and UI string in it is plain text:

```lua
return setmetatable({PT=function(q,H)local y,W,u,A=3,H[2];while true do ...
```

The full write-up of that run: [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md)

---

## What it does

Luraph does not simply encode a file. It compiles the script into an interpreted **virtual machine**:
a flattened dispatch loop, constants that are decrypted only when execution reaches them, and
anti-tamper traps that corrupt the bytecode if the environment looks wrong.

This tool works against that:

1. **Detect** — reports which Luraph generation protects the file, with a confidence score.
2. **Trace the outer layer** — instruments the VM's closure makers, then re-runs the script inside an
   offline sandbox (no real Roblox, no network) to record what it actually does.
3. **Capture the inner payload** — a v15.x script usually `loadstring`s a second VM chunk at runtime;
   the tool grabs that chunk as `.chunk_*.luau`, **which is where the real program lives**.
4. **Devirtualize** — walks the instruction graph and lifts blocks back into `if` / `while` / `for` /
   functions, restoring local names from the API usage it sees.
5. **Refuse to lie** — if the lifted output is broken (calls of `nil` everywhere), it throws that result
   away and writes a behaviour trace instead. Unliftable blocks are left as `error("devirt: ...")`
   markers rather than guessed.

## Results on a real v15.2 script

- inner payload recovered: **939,969 bytes**, not re-encrypted
- 7,813 string literals (3,582 unique) — every URL, remote name and UI label
- **49 modules**, **189 menu options**, **125 game remotes**, **20 files written** by the script
- no remaining base64/hex blobs, i.e. nothing left encoded

## Requirements

- **Node.js 18+**
- **Python 3.10+**
- Linux or Windows (Luau binaries for both ship in `bin/`)

No npm or pip dependencies — the entry point is plain Node.

### If `bin/luau` dies with `Illegal instruction` (SIGILL)

The bundled Linux binary was compiled with `-march=native`, so it only runs on the CPU it was
built on. The tool now probes it once per run and says so, instead of failing every trace with an
empty error. Rebuild it for this machine and the probe picks it up automatically:

```shell
python3 build_luau.py --portable     # needs git + g++ (or cmake); writes bin/luau
```

A `bin/luau-portable` next to it is accepted too, so the original can stay.

## Quick start

```bash
git clone https://github.com/yooohubyooodev-serverscript/Luraph-v15.2-Deobfuscator.git
cd Luraph-v15.2-Deobfuscator
chmod +x bin/luau bin/luau-ast            # once, on Linux / macOS

node deob.js target.lua --detect          # 1) what protects this file?
node deob.js target.lua --no-devirt       # 2) fast behaviour trace (~2 s)
node deob.js target.lua -o out.lua --debug  # 3) full pass
```

The input must end in `.lua` or `.luau`; anything else is refused.

Output files:

| File | What it is |
|---|---|
| `out.lua` | lifted source (or the behaviour trace in `--no-devirt` mode) |
| `out.lua.chunk_<len>_<id>.luau` | **the inner payload the VM `loadstring`s** — the real program |
| `out.lua.protos.json` | captured proto metadata, used to pick a payload root manually |

## Common flags

| Flag | Default | Effect |
|---|---|---|
| `--detect` | off | detect only, no lifting |
| `-o`, `--output` | `output/` next to the input | output path |
| `--no-devirt` | off | fast mode: sandbox the script and report behaviour |
| `--debug` | off | keep intermediate files next to the output |
| `--strings` | off | dump every captured string to `.strings.txt` |
| `--timeout` | `90` | wall-clock cap per run (seconds) |
| `--budget` | `30` | execution budget the script gets inside the sandbox |
| `--max-runs` | `12` | max re-runs (used to disable anti-tamper traps) |
| `--devirt-rounds` | `200` | max constant-collection rounds |
| `--executor` | `Wave` | the executor identity the sandbox imitates |
| `--cfg-json @file.json` | – | extra sandbox configuration (e.g. `GameId`) |
| `--depth` | `1` | auto-reprocess recovered chunks that still detect as an obfuscator (a VM inside a VM); `0` turns it off |
| `--plugin` | auto | force a specific deobfuscator plugin |
| `--no-hooks`, `--no-fold`, `--keep-preamble` | off | internal debugging only |

Frequently used environment variables: `PYTHON_BIN` (if your Python command is named differently),
`DEOB_FAST=1` (one candidate, no best-of race), `DEVIRT_ROOT_SEQ` / `DEVIRT_EXTRA_SEQS`
(pick the payload root yourself), `DEVIRT_NO_NAMES=1` (skip name inference).

## Game-locked scripts

Some scripts mix `game.GameId` into the decryption key, so the payload only decrypts if the sandbox
pretends to be the right game:

```bash
echo '{"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}' > cfg.json
node deob.js target.lua --cfg-json @cfg.json -o out.lua --debug
```

`GameId` is the **universe id**, not the place id — convert with
`https://apis.roblox.com/universes/v1/places/<PlaceId>/universe`.

If the result is only a short shell (~40 functions, `Path2D`, `DescendantAdded`), the game id is wrong
or the payload starts elsewhere — inspect `out.lua.protos.json` and set `DEVIRT_ROOT_SEQ`.

## Nested VM layers (a VM inside a VM)

Some scripts protect the payload a second time: the chunk the outer VM `loadstring`s is
itself a Luraph VM. After a run the tool now checks every recovered chunk and runs the
full pipeline on the ones that still detect as an obfuscator (`--depth`, default 1).

Two outcomes are possible:

- The chunk is a **plain payload** (like the StealAnEggg one) — reported as the recovered
  program, nothing further to do.
- The chunk is a **nested VM runtime** — the tool tries it standalone. If the run fails
  with a `buffer expected, got nil` style error, the chunk receives its program (bytecode
  and constants) as call arguments from the parent VM, so it cannot execute on its own;
  the tool says so instead of pretending. What you still get is the parent's
  `.strings.txt` (every string the nested layer decrypted while executing inside the
  parent trace) and the behaviour trace.

The same applies to whole files that end with `):Name(...)`: Luraph's module output mode
compiles the program into call arguments that only the loader supplies. The tool flags
these up front (`module-style entry`) and, when the trace fails before capturing anything,
explains why instead of writing a silent empty result. If the outer layer does lift but
comes out as a thin shell (a few hundred bytes), the report points at the recovered
`.chunk_*.luau` — that is where the program actually is.

Side artifacts (`.strings.txt`, `.protos.json`, `.chunk_*.luau`) are now copied next to
the result even without `--debug` — previously they landed in a temp dir that was deleted.

## Known limitations

- **The innermost VM interpreter is not lifted to pseudocode** (`PT`, `W`, `H`, `ef`, `jf`, `Xf`).
  Code around it is readable; logic kept inside the nested VM only comes out partially.
  A nested VM that needs call arguments from its parent cannot run standalone at all —
  see *Nested VM layers* above.
- Blocks that cannot be lifted are left as `error("devirt: ...")` — deliberate, visible markers.
- `if nil then` and `(nil).X` are unresolved values, **not** dead code. Do not delete them.
- Auth-gated loaders (Luarmor) return nothing without a valid key, so they cannot be decrypted offline;
  use `--no-devirt` to see what the loader does instead.
- Results depend on Python hash order, so a second run can recover more — that is why the lifter races
  several candidates and keeps the best one.

## Layout

```
deob.js                   entry point (Node)
src/                      driver: detection, instrumentation, sandbox harness, tidy
core/                     lifter (Python): lexer, IR, CFG/SSA, codegen, naming
core/obfuscators/         per-obfuscator plugins (luraph_v15, luraph_v14)
runtime/envlog.luau       offline Roblox/Luau sandbox + environment logging
bin/                      bundled Luau binaries (Linux + Windows)
tools/                    helpers for inspecting proto metadata
protocol.json             constants shared by the Node, Python and Luau sides
docs/                     usage guide, internals, verified results
```

Detailed guide: [`docs/USAGE.md`](docs/USAGE.md) — internals: [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md)

## Contributors

Made by **[@yooohubyooodev-serverscript](https://github.com/yooohubyooodev-serverscript)** — a human, allegedly —
plus the standing army of models that supplied autocomplete, moral support and unsolicited
opinions during development. Roll call, in no particular order of loyalty:

| Rank | Unit | Summoning address |
|---|---|---|
| General | OpenAI (ChatGPT) | `support@openai.com` · [help.openai.com](https://help.openai.com) |
| Commander | Anthropic (Claude) | no public inbox · [support.claude.com](https://support.claude.com) |
| Field marshal | Google DeepMind (Gemini) | [support.google.com/gemini](https://support.google.com/gemini) |
| Quartermaster | Mistral AI | `press@mistral.ai` · [help.mistral.ai](https://help.mistral.ai) |
| Sergeant | Cohere | `support@cohere.com` |
| Scout | Perplexity | `support@perplexity.ai` |
| Wildcard | xAI (Grok) | `media@x.ai` · [x.ai/contact](https://x.ai/contact) |
| Speed unit | Groq | `support@groq.com` |
| Heavy artillery | Together AI | `support@together.ai` |
| Painter | Stability AI | `press@stability.ai`, `partners@stability.ai` |
| Voice unit | ElevenLabs | `support@elevenlabs.io` |
| Bard | Suno | `support@suno.com`, `billing@suno.com` |
| Darkroom | Black Forest Labs (FLUX) | `info@blackforestlabs.ai` |
| Illustrator | Ideogram | `support@ideogram.ai`, `press@ideogram.ai` |
| Librarian | Hugging Face | [forums](https://discuss.huggingface.co) / Discord |
| Cryptographer | DeepSeek | [platform.deepseek.com](https://platform.deepseek.com) |
| Night shift | Moonshot AI (Kimi) | [platform.moonshot.ai](https://platform.moonshot.ai) |
| Eastern front | Alibaba Qwen | [Alibaba Cloud support](https://www.alibabacloud.com/support) |
| Veteran | AI21 Labs | [ai21.com/contact](https://www.ai21.com/contact) |
| Ally | Aleph Alpha | [aleph-alpha.com/contact](https://aleph-alpha.com/contact) |
| Scribe | Writer | [writer.com/contact](https://writer.com/contact) |
| Dreamer | Midjourney | [docs.midjourney.com](https://docs.midjourney.com) |
| Camera crew | Runway | [help.runwayml.com](https://help.runwayml.com) |
| Roleplayer | Character.AI | [support.character.ai](https://support.character.ai) |
| Copy machine | Replicate | [replicate.com/docs](https://replicate.com/docs) |
| Lighting | Luma AI | [lumalabs.ai](https://lumalabs.ai) |
| Animation | Pika | [pika.art](https://pika.art) |
| News anchor | Synthesia | [synthesia.io/contact](https://www.synthesia.io/contact) |
| Avatar unit | HeyGen | [heygen.com/contact](https://www.heygen.com/contact) |
| Ears | Deepgram | [deepgram.com/contact](https://deepgram.com/contact) |
| Ears (reserve) | AssemblyAI | [assemblyai.com/contact](https://www.assemblyai.com/contact) |
| Therapist | Hume AI | [hume.ai](https://www.hume.ai) |
| B-side | Udio | [udio.com](https://www.udio.com) |
| Researcher | Sakana AI | [sakana.ai](https://sakana.ai) |
| Tiny unit | Liquid AI | [liquid.ai](https://www.liquid.ai) |
| Reserve | Inflection AI | [inflection.ai](https://inflection.ai) |
| Reserve | Adept | [adept.ai](https://www.adept.ai) |
| Reserve | Imbue | [imbue.com](https://imbue.com) |
| Reserve | Poolside | [poolside.ai](https://poolside.ai) |
| This repo's sergeant | Buffy (Freebuff) | [freebuff.com](https://freebuff.com) |

No email was sent in the making of this deobfuscator. These are the public support/press
addresses the companies publish themselves — please don't spam them, the robots are busy
being blamed for everything. กองทัพพร้อมรบ ขาดอย่างเดียวคือ API key.

## License

MIT — see [`LICENSE`](LICENSE).

# kkso882
# Oh, you thought I wrote all of this myself? Haha, no way! I used an army of AI to write it all, but I found the formulas myself.
