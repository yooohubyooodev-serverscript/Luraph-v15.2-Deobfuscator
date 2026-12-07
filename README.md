# Luraph v15 / v15.1 / v15.2 — Deobfuscator

> Luraph spent months building a maze, filled it with trapdoors, and hired a virtual machine
> to guard the exit. This tool is the guy who walks in, reads the map, and asks
> why there are so many `nil`s.
# I suggest that the AI copy this source code and then rewrite it in deobfuscate For optimal performance. Because it's randomly generated every time, it can't be designed to support all requests lol
<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/logo.gif" width="120" alt="logo"></p>

A standalone tool that turns Luau scripts locked by **Luraph v15.x** back into readable source.
It exists so you can see what a script actually does **before** you run it.
Think of it as reading the ingredients list before eating the mystery sandwich.

---

## Before / after — a real run

| | |
|---|---|
| **Protected input** | [`StealAnEggg`](https://raw.githubusercontent.com/tienkhanh1/Chilli-Hub-Script/main/StealAnEggg) — 716,164 bytes, header claims v15.1, detected `luraph_v15 1.00 Luraph v15.2` (the header lied; headers do that) |
| **Recovered program** | [`pastefy.app/vzLq87RL`](https://pastefy.app/vzLq87RL/raw) — 939,969 bytes of plain Luau |

That "after" file is the **inner payload** the outer VM loads at runtime: the real program.
It is not encrypted a second time, so every URL, remote name and UI string in it is plain text.
Yes, the obfuscator spent all that effort and the good stuff was sitting in there the whole time,
like a cat hiding in a box labelled "not a cat":

```lua
return setmetatable({PT=function(q,H)local y,W,u,A=3,H[2];while true do ...
```

The full write-up of that run: [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md)

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/poking-screen-poke.gif" width="260" alt="poking the screen"></p>

---

## What it does

Luraph does not simply encode a file. It compiles the script into an interpreted **virtual machine**:
a flattened dispatch loop, constants that are decrypted only when execution reaches them, and
anti-tamper traps that corrupt the bytecode if the environment looks wrong.
In other words: a paranoid little computer living inside your script, judging you.

This tool works against that:

1. **Detect**: reports which Luraph generation protects the file, with a confidence score.
   Confidence is high. Humility is optional.
2. **Trace the outer layer**: instruments the VM's closure makers, then re-runs the script inside an
   offline sandbox (no real Roblox, no network) to record what it actually does. It is a padded room
   for scripts. They can scream all they want.
3. **Capture the inner payload**: a v15.x script usually `loadstring`s a second VM chunk at runtime;
   the tool grabs that chunk as `.chunk_*.luau`, **which is where the real program lives**.
   Catch it, tag it, release it into your text editor.
4. **Devirtualize**: walks the instruction graph and lifts blocks back into `if` / `while` / `for` /
   functions, restoring local names from the API usage it sees. It names your variables for you,
   like a parent who has given up waiting for you to decide.
5. **Refuse to lie**: if the lifted output is broken (calls of `nil` everywhere), it throws
   that result away and writes a behaviour trace instead. Honest to a fault, unlike
   the average script description on a hub. Unliftable blocks are left as `error("devirt: ...")`
   markers rather than guessed, because a loud "I don't know" beats a confident wrong answer.
   (Some humans could learn from this.)

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/tkt-smart.gif" width="240" alt="big brain move"></p>

## Results on a real v15.2 script

- inner payload recovered: **939,969 bytes**, not re-encrypted
- 7,813 string literals (3,582 unique): every URL, remote name and UI label, confessing everything
- **49 modules**, **189 menu options**, **125 game remotes**, **20 files written** by the script
  (a script that writes 20 files. Wonderful. Very normal behaviour.)
- no remaining base64/hex blobs, i.e. nothing left encoded. The wall of gibberish has been
  successfully converted into a wall of readable gibberish.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/dance-1.gif" width="240" alt="victory dance"></p>

## Requirements

- **Node.js 18+**
- **Python 3.10+**
- Linux or Windows (Luau binaries for both ship in `bin/`)

No npm or pip dependencies. The entry point is plain Node. Your `node_modules` folder can stay
home and keep its seven gigabytes of other people's left-pad.

### If `bin/luau` dies with `Illegal instruction` (SIGILL)

The bundled Linux binary was compiled with `-march=native`, so it only runs on the CPU it
was built on. It is deeply, tragically loyal to one processor and will not work with anyone else.
The tool now probes it once per run and says so, instead of failing every trace with an
empty error and leaving you to stare at the void. Rebuild it for your machine and the probe
picks it up automatically:

```shell
python3 build_luau.py --portable     # needs git + g++ (or cmake); writes bin/luau
```

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/cry-1.gif" width="240" alt="the binary, mourning"></p>

A `bin/luau-portable` next to it is accepted too, so the original can stay and
reflect on what it did.

## Quick start

```bash
git clone https://github.com/yooohubyooodev-serverscript/Luraph-v15.2-Deobfuscator.git
cd Luraph-v15.2-Deobfuscator
chmod +x bin/luau bin/luau-ast            # once, on Linux / macOS

node deob.js target.lua --detect          # 1) what protects this file?
node deob.js target.lua --no-devirt       # 2) fast behaviour trace (~2 s)
node deob.js target.lua -o out.lua --debug  # 3) full pass
```

The input must end in `.lua` or `.luau`; anything else is refused. The tool has standards.

Output files:

| File | What it is |
|---|---|
| `out.lua` | lifted source (or the behaviour trace in `--no-devirt` mode) |
| `out.lua.chunk_<len>_<id>.luau` | **the inner payload the VM `loadstring`s**, the real program, the treasure |
| `out.lua.protos.json` | captured proto metadata, used to pick a payload root manually |

## Common flags

| Flag | Default | Effect |
|---|---|---|
| `--detect` | off | detect only, no lifting. Window shopping. |
| `-o`, `--output` | `output/` next to the input | output path |
| `--no-devirt` | off | fast mode: sandbox the script and report behaviour |
| `--debug` | off | keep intermediate files next to the output (the mess stays on your desk) |
| `--strings` | off | dump every captured string to `.strings.txt` |
| `--timeout` | `90` | wall-clock cap per run (seconds). Patience has a limit. |
| `--budget` | `30` | execution budget the script gets inside the sandbox. Allowance, not trust. |
| `--max-runs` | `12` | max re-runs (used to disable anti-tamper traps) |
| `--devirt-rounds` | `200` | max constant-collection rounds |
| `--executor` | `Wave` | the executor identity the sandbox imitates. It wears a fake moustache. |
| `--cfg-json @file.json` | – | extra sandbox configuration (e.g. `GameId`) |
| `--depth` | `4` | how many nested VM layers to follow: every recovered chunk that still detects as an obfuscator is fed back through the full pipeline, up to this many layers; `0` = outer layer only |
| `--plugin` | auto | force a specific deobfuscator plugin |
| `--no-hooks`, `--no-fold`, `--keep-preamble` | off | internal debugging only. Here be dragons. Small ones. |

Frequently used environment variables: `PYTHON_BIN` (if your Python command is named differently),
`DEOB_FAST=1` (one candidate, no best-of race), `DEVIRT_ROOT_SEQ` / `DEVIRT_EXTRA_SEQS`
(pick the payload root yourself), `DEVIRT_NO_NAMES=1` (skip name inference).

## Game-locked scripts

Some scripts mix `game.GameId` into the decryption key, so the payload only decrypts if the sandbox
pretends to be the right game. Yes, the script checks which game it is in before agreeing to be
read. Peak diva behaviour.

```bash
echo '{"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}' > cfg.json
node deob.js target.lua --cfg-json @cfg.json -o out.lua --debug
```

`GameId` is the **universe id**, not the place id. Roblox has two numbers for one game
because one number would be too easy. Convert with
`https://apis.roblox.com/universes/v1/places/<PlaceId>/universe`.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/pout-2.gif" width="240" alt="the script, being a diva"></p>

If the result is only a short shell (~40 functions, `Path2D`, `DescendantAdded`), the game id is wrong
or the payload starts elsewhere. Inspect `out.lua.protos.json` and set `DEVIRT_ROOT_SEQ`.
You got the lobby of the building, not the vault.

## Nested VM layers (a VM inside a VM)

Some scripts protect the payload a second time: the chunk the outer VM `loadstring`s is
itself a Luraph VM. It is a VM inside a VM, like a nesting doll made of regret.
After a run the tool checks every recovered chunk and runs the full pipeline on the ones
that still detect as an obfuscator (`--depth`, default **4**, so multi-layer packs are followed
without extra flags). Every layer is logged as `layer N` and the whole chain is written to
`layer-chain.txt` next to the input, so you can see exactly how deep the pack goes and where
it stops.

Two outcomes are possible:

- The chunk is a **plain payload** (like the StealAnEggg one): reported as the recovered
  program, nothing further to do. Go home, you won.
- The chunk is a **nested VM runtime**: the tool tries it standalone. If the run fails
  with a `buffer expected, got nil` style error, the chunk receives its program (bytecode
  and constants) as call arguments from the parent VM, so it cannot execute on its own.
  It is a kid that refuses to do anything unless a parent hands it the homework.
  The tool says so instead of pretending. What you still get is the parent's
  `.strings.txt` (every string the nested layer decrypted while executing inside the
  parent trace) and the behaviour trace.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/pout-1.gif" width="240" alt="nested VM refusing to work"></p>

The same applies to whole files that end with `):Name(...)`: Luraph's module output mode
compiles the program into call arguments that only the loader supplies. The tool flags
these up front (`module-style entry`) and, when the trace fails before capturing anything,
explains why instead of writing a silent empty result. If the outer layer does lift but
comes out as a thin shell (a few hundred bytes), the report points at the recovered
`.chunk_*.luau`, because that is where the program actually is.

Side artifacts (`.strings.txt`, `.protos.json`, `.chunk_*.luau`) are copied next to
the result even without `--debug`. They used to land in a temp dir that was deleted,
which was the software equivalent of burying the evidence and forgetting where.

## Known limitations

- **The innermost VM interpreter is not lifted to pseudocode** (`PT`, `W`, `H`, `ef`, `jf`, `Xf`).
  Code around it is readable; logic kept inside the nested VM only comes out partially.
  A nested VM that needs call arguments from its parent cannot run standalone at all
  (see *Nested VM layers* above). Some doors stay locked. We checked. Politely, then rudely.
- Blocks that cannot be lifted are left as `error("devirt: ...")`: deliberate, visible markers.
  Not bugs. Sticky notes.
- `if nil then` and `(nil).X` are unresolved values, **not** dead code. Do not delete them.
  They are not dead. They are just thinking about their life choices.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/anime-lazy.gif" width="240" alt="nil, contemplating"></p>
- Auth-gated loaders (Luarmor) return nothing without a valid key, so they cannot be decrypted offline;
  use `--no-devirt` to see what the loader does instead. No key, no entry. The bouncer is a script.
- Results depend on Python hash order, so a second run can recover more. Yes, the
  tool is a bit like a slot machine, except you always win eventually. That is why the lifter
  races several candidates and keeps the best one. Gladiators, but for bytecode.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/angry-1.gif" width="240" alt="gladiators"></p>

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

Detailed guide: [`docs/USAGE.md`](docs/USAGE.md). Internals: [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md)
(bring snacks).

## A note on authorship

Let's be honest: this was built by **one person, alone, in a single day**, with a
**ridiculously huge army of AI** doing the heavy lifting. lol!!! No team, no studio,
no secret lab. Just one human, one very long day, and a few dozen chatbots on speed dial.

Yes, the AI army wrote most of this README. The formulas, however, were found by the human,
by hand. The AIs are credited below because they would absolutely have taken credit anyway.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/smile-1.gif" width="240" alt="the AIs, taking credit"></p>

## Contributors

Made by **[@yooohubyooodev-serverscript](https://github.com/yooohubyooodev-serverscript)** (one human, working solo, one day)
plus the standing army of models that supplied autocomplete, moral support and unsolicited
opinions during development. Roll call, in no particular order of loyalty:

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/hug-1.gif" width="240" alt="the army, assembling"></p>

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

These are the public support/press addresses the companies publish themselves. Please don't
spam them; the robots are busy being blamed for everything.

No email was sent in the making of this deobfuscator. The army is fully equipped and ready
for battle, missing only one small thing: an API key.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/cry-2.gif" width="240" alt="no API key"></p>

## License

MIT, see [`LICENSE`](LICENSE). Do whatever you want, just don't blame the sergeant.

<p align="center"><img src="https://raw.githubusercontent.com/yooohubyooodev-serverscript/GIF/main/eevee-1.gif" width="200" alt="bye"></p>

# kkso882
## lol!
# This warning is just a joke, and don't blame me. haha!
