# Luraph v15 / v15.1 / v15.2 — Deobfuscator

เครื่องมือสำหรับ **แกะสคริปต์ Luau ที่ถูกล็อกด้วย Luraph v15.x** ให้กลับมาเป็นโค้ดที่อ่านออก
ใช้เพื่อ *ตรวจก่อนรัน* ว่าในไฟล์นั้นมีอะไรซ่อนอยู่ — ไม่ใช่เพื่อเอางานคนอื่นไปใช้

> เอกสารชุดนี้เขียนจาก **ผลรันจริงของเราเอง** (ดู [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md))
> ไม่ได้คัดลอกคู่มือของใครมา

---

## 1. มันทำอะไรได้

Luraph ไม่ได้ "เข้ารหัสทั้งไฟล์" แต่แปลงสคริปต์เป็น **เครื่องจักรเสมือน (VM)** ที่มีลูปแจกจ่ายคำสั่ง,
ค่าคงที่ถูกถอดรหัสตอนรัน และมีกับดักกันการดัดแปลง เครื่องมือนี้จะ:

1. **ตรวจชนิด** — บอกว่าไฟล์นี้ล็อกด้วย Luraph เวอร์ชันไหน (มีคะแนนความมั่นใจ)
2. **แกะชั้นนอก** — แทรกจุดวัดในตัวสร้าง closure ของ VM แล้วรันสคริปต์ซ้ำในกล่องทรายออฟไลน์
   (ไม่มี Roblox จริง ไม่มีเน็ต) เพื่อดักจับว่าโค้ดเรียกอะไร ที่ไหน
3. **ดึง payload ชั้นใน** — สคริปต์ Luraph v15.x มัก `loadstring` ชุด VM ก้อนที่สองตอนรัน
   เครื่องมือจะจับก้อนนั้นออกมาเป็นไฟล์ `.chunk_*.luau` **ซึ่งนั่นคือที่อยู่ของโปรแกรมจริง**
4. **แปลงกลับ (devirtualize)** — ไล่กราฟการไหลของคำสั่ง ยกบล็อกกลับเป็น `if`/`while`/`for`/ฟังก์ชัน
   แล้วคืนชื่อตัวแปรจากบริบท API ที่เจอ
5. **ตรวจผล** — ถ้าผลลัพธ์ออกมาเสีย (เรียก `nil` กระจาย) มันจะ *ไม่ยอมให้ไฟล์เสีย* แต่เขียน behavior trace ให้แทน
   คือ **พังแล้วพังให้เห็น** ไม่ปล่อยโค้ดผิดออกมาเงียบ ๆ

## 2. ผลที่ได้จริงกับสคริปต์ v15.2 หนึ่งตัว

สคริปต์ Roblox ขนาด 716 KB (หัวไฟล์อ้าง v15.1, ตรวจจริงได้ v15.2):

- แกะชั้นนอกได้, กับดักกันดัดแปลงถูกปิดชั่วคราวเพื่อให้รันจนจบ
- **ดึง payload ชั้นในได้ 939,969 ไบต์** และ payload นั้นไม่ได้เข้ารหัสซ้ำ
  → กู้ string ได้ 7,813 จุด (ไม่ซ้ำ 3,582 ค่า) ครบทุก URL / ชื่อ remote / ข้อความ UI
- ข้างในมี **49 โมดูล, 189 ตัวเลือกเมนู, 125 remote/โมดูลในเกม, 20 ไฟล์ที่เขียนลงเครื่อง**
- ไม่เหลือก้อน base64/hex ที่ยังเข้ารหัสอยู่เลย

รายละเอียดทั้งหมด: [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md)

## 3. เริ่มใช้

ต้องมี **Node.js 18+** และ **Python 3.10+** (ไม่ต้อง `npm install` / `pip install` อะไรเลย
ไบนารี Luau มีมาให้ใน `bin/` แล้ว)

```bash
git clone https://github.com/yooohubyooyoodev-serverscript/Luraph-v15.2-Deobfuscator.git
cd Luraph-v15.2-Deobfuscator
chmod +x bin/luau bin/luau-ast          # ครั้งเดียว (Linux / macOS)

node deob.js ไฟล์.lua --detect           # 1) ดูเฉย ๆ ว่าล็อกด้วยอะไร
node deob.js ไฟล์.lua --no-devirt        # 2) ดูพฤติกรรมเร็ว ๆ ~2 วิ ว่ามันไปเรียกอะไร
node deob.js ไฟล์.lua -o out.lua --debug # 3) แกะเต็มรูปแบบ
```

> ไฟล์ต้องลงท้าย `.lua` หรือ `.luau` เท่านั้น ไม่งั้นเครื่องมือจะปฏิเสธ

ไฟล์ที่ได้:

| ไฟล์ | คืออะไร |
|---|---|
| `out.lua` | โค้ดที่แปลงกลับแล้ว (หรือ behavior trace ถ้าใช้ `--no-devirt`) |
| `out.lua.chunk_<ขนาด>_<ไอดี>.luau` | **payload ชั้นใน** ที่ VM ชั้นนอก `loadstring` ขึ้นมา — โปรแกรมจริงอยู่ที่นี่ |
| `out.lua.protos.json` | ข้อมูล proto ที่ดักได้ ใช้วิเคราะห์ต่อ |

## 4. ธงคำสั่งที่ใช้บ่อย

| ธง | ค่าเริ่มต้น | ผล |
|---|---|---|
| `--detect` | – | ตรวจอย่างเดียว ไม่แกะ |
| `-o`, `--output` | `output/` ข้างไฟล์ต้นฉบับ | กำหนดที่อยู่ไฟล์ผลลัพธ์ |
| `--no-devirt` | ปิด | โหมดเร็ว: รันในกล่องทรายแล้วรายงานพฤติกรรม |
| `--debug` | ปิด | เก็บไฟล์กลางทั้งหมดไว้ และให้ path ตามที่กำหนด |
| `--strings` | ปิด | ดัมป์ string ที่เจอทั้งหมดออกเป็น `.strings.txt` |
| `--timeout` | `90` | เพดานเวลา (วินาที) ของแต่ละรอบรัน |
| `--budget` | `30` | งบเวลาที่สคริปต์ได้รันในกล่องทราย |
| `--max-runs` | `12` | จำนวนรอบสูงสุดเมื่อต้องรันซ้ำ (เช่นตอนปิดกับดัก) |
| `--devirt-rounds` | `200` | จำนวนรอบเก็บค่าคงที่สูงสุด |
| `--executor` | `Wave` | ชื่อ executor ที่กล่องทรายจะแกล้งเป็น |
| `--cfg-json @ไฟล์.json` | – | ยัดค่าตั้งพิเศษเข้ากล่องทราย (เช่น `GameId`) |
| `--plugin` | ตรวจอัตโนมัติ | บังคับใช้ตัวแกะตัวใดตัวหนึ่ง |
| `--no-hooks` / `--no-fold` / `--keep-preamble` | ปิด | ใช้ตอนดีบักภายในเท่านั้น |

ตัวแปรสภาพแวดล้อมที่ใช้บ่อย: `PYTHON_BIN` (ถ้าคำสั่ง python ของคุณชื่ออื่น),
`DEOB_FAST=1` (เร็วที่สุด ไม่แข่งหลายตัว),
`DEVIRT_ROOT_SEQ`, `DEVIRT_EXTRA_SEQS` (เลือกจุดเริ่มของ payload เอง),
`DEVIRT_NO_NAMES=1` (ข้ามการเดาชื่อตัวแปร)

## 5. สคริปต์ที่ล็อกกับเกม

บางตัวผสม `GameId` ของเกมเข้ากับกุญแจถอดรหัส ถ้าไม่บอกกล่องทรายว่าเป็นเกมอะไร มันจะถอดได้แค่เปลือกกันดัดแปลง

```bash
echo '{"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}' > cfg.json
node deob.js ไฟล์.lua --cfg-json @cfg.json -o out.lua --debug
```

`GameId` คือ **universe id** ไม่ใช่ place id — แปลงได้จาก
`https://apis.roblox.com/universes/v1/places/<PlaceId>/universe`

ถ้าผลที่ได้เป็นแค่เปลือกสั้น ๆ (~40 ฟังก์ชัน, `Path2D`, `DescendantAdded`) แปลว่าเกมยังไม่ตรง
หรือ payload เริ่มคนละจุด ให้ดู `out.lua.protos.json` และเลือก seq เองด้วย `DEVIRT_ROOT_SEQ`

## 6. ข้อจำกัดที่ต้องบอกตรง ๆ

- **ตัว interpreter ของ VM ชั้นในยังไม่ถูกยกเป็น pseudocode** (ฟังก์ชันกลุ่ม `PT`, `W`, `H`, `ef`, `jf`, `Xf`)
  โค้ดรอบ ๆ อ่านได้ แต่ตรรกะที่ซ่อนอยู่ใน VM ซ้อนจะออกมาไม่ครบ
- บล็อกที่ยกไม่ได้จะถูกทิ้งเป็น `error("devirt: ...")` — ตั้งใจให้เห็น ไม่ใช่โค้ดจริง
- `if nil then` / `(nil).X` คือค่าที่ยังไม่ถูกแก้ ไม่ใช่โค้ดตาย ห้ามลบ
- ตัวโหลดที่ต้องล็อกอิน/ใช้คีย์ (เช่น Luarmor) จะไม่ยอมคืนเนื้อหาให้ถ้าไม่มีคีย์ ⇒ แกะออฟไลน์ไม่ได้
  ใช้ `--no-devirt` ดูพฤติกรรมของตัวโหลดแทน
- ผลลัพธ์ขึ้นกับ hash order ของ Python ⇒ รันซ้ำอาจได้ครบกว่า (โค้ดจึงแข่งหลายตัวเลือกและเก็บอันที่ดีที่สุด)

## 7. โครงสร้างรีโป

```
deob.js                   จุดเริ่มต้น (Node)
src/                      ตัวขับ: ตรวจชนิด, แทรก hook, กล่องทราย, tidy
core/                     ตัวยกโค้ด (Python): lexer, IR, CFG/SSA, codegen, ตั้งชื่อ
core/obfuscators/         ปลั๊กอินแยกตามตัวปิดรหัส (luraph_v15, luraph_v14)
runtime/envlog.luau       กล่องทราย Roblox/Luau + ตัวบันทึกสภาพแวดล้อม
bin/                      ไบนารี Luau (Linux + Windows)
tools/                    สคริปต์ช่วยดู proto
protocol.json             ค่าคงที่ของโปรโตคอลระหว่าง Node / Python / Luau
docs/                     คู่มือและผลทดสอบของเรา
```

คู่มือละเอียด: [`docs/USAGE.md`](docs/USAGE.md) — หลักการทำงาน: [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md)

## 8. สัญญาอนุญาต

MIT — ดู [`LICENSE`](LICENSE)

โค้ดตั้งต้นสืบทอดมาจากโปรเจกต์ `luraph-v15-deobfuscator` (MIT, © 2026 caomod2077)
ส่วนปลั๊กอิน v15.2, การจัดการ payload ชั้นใน และเอกสารในรีโปนี้ เป็นงานที่ทำและทดสอบเองในรีโปนี้

---

## English

A standalone defensive tool that recovers readable Luau from scripts protected by
**Luraph v15 / v15.1 / v15.2**. It detects the protection, sandboxes the script offline
(no Roblox, no network), captures the **inner payload** the outer VM `loadstring`s,
and lifts the VM back into normal `if`/loops/functions with inferred names.

```bash
node deob.js target.lua --detect        # what protects this file?
node deob.js target.lua --no-devirt     # fast behaviour trace (~2 s)
node deob.js target.lua -o out.lua --debug   # full pass
```

Everything in this repo's docs was produced by running the tool on real samples —
see [`docs/VERIFIED-RESULTS.md`](docs/VERIFIED-RESULTS.md). Known limit: the innermost
VM interpreter is not turned into pseudocode, and auth-gated loaders (Luarmor) cannot be
decrypted offline. MIT licensed; the base engine originates from `luraph-v15-deobfuscator`
(© 2026 caomod2077), with the v15.2 plugin, inner-payload handling and this documentation
written and verified here.

# kkso882
