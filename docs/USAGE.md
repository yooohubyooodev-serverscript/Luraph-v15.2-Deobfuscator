# คู่มือใช้งาน — ทีละขั้น

คู่มือนี้เขียนจากการใช้งานจริงกับสคริปต์ Luraph v15.2 ขนาด 716 KB
(ผลเต็มอยู่ใน [`VERIFIED-RESULTS.md`](VERIFIED-RESULTS.md))
ถ้าอยากรู้ว่าข้างในทำงานอย่างไร ไปที่ [`HOW-IT-WORKS.md`](HOW-IT-WORKS.md)

> ใช้กับโค้ดที่คุณเป็นเจ้าของ หรือที่ได้รับอนุญาตให้ตรวจสอบ เป้าหมายคือดูว่ามีอะไรร้าย ๆ ซ่อนอยู่ก่อนรัน

---

## 0. เตรียมเครื่อง

```bash
node --version     # ต้อง 18 ขึ้นไป
python --version   # ต้อง 3.10 ขึ้นไป
```

ไม่ต้องติดตั้งแพ็กเกจใด ๆ ไบนารี Luau มากับรีโปแล้ว:

```bash
chmod +x bin/luau bin/luau-ast          # Linux / macOS ทำครั้งเดียว
```

ถ้าคำสั่ง Python ของคุณไม่ได้ชื่อ `python`/`python3` ให้ตั้ง `PYTHON_BIN`
(เช่น `export PYTHON_BIN=py` หรือ `set PYTHON_BIN=py` บน Windows)
ถ้ามี PyPy และอยากให้เร็วขึ้น วางไว้ที่ `pypy/bin/pypy3` (Linux) หรือ `pypy/pypy3.exe` (Windows)
หรือชี้ด้วย `DEOB_PYPY` — ไม่มีก็ใช้ CPython ปกติได้

---

## 1. ตรวจก่อนว่าล็อกด้วยอะไร

```bash
node deob.js เป้าหมาย.lua --detect
```

ได้ผลแบบ `ชื่อไฟล์<TAB>plugin<TAB>ความมั่นใจ<TAB>ป้ายชื่อ` เช่น

```
StealAnEggg.lua   luraph_v15   1.00   Luraph v15.2
```

ความมั่นใจ 1.00 = เจอหัวไฟล์ที่ระบุ v15.2 ตรง ๆ, 0.95 = v15 อื่น, 0.85 = ไม่มีหัวไฟล์แต่รูปทรง VM ใช่

---

## 2. ดูพฤติกรรมแบบเร็ว (ปลอดภัยที่สุด)

```bash
node deob.js เป้าหมาย.lua --no-devirt -o trace.lua
```

รอบนี้สคริปต์จะได้รันในกล่องทรายออฟไลน์ แล้วคืนบันทึกว่ามัน **ไปเรียกอะไร**:
URL ที่ยิง, remote ที่ยิง, ฟอร์ม UI ที่สร้าง, ไฟล์ที่เขียน, `loadstring` ที่รับโค้ดจากเน็ต
ใช้ตอนที่ยังไม่อยากแกะทั้งไฟล์ หรือตอนที่ไฟล์นั้นกันการแกะไว้แน่นหนา

ถ้าอยากได้ string ดิบทั้งหมดด้วย เติม `--strings` (จะได้ไฟล์ `.strings.txt`)

---

## 3. แกะเต็มรูปแบบ

```bash
node deob.js เป้าหมาย.lua -o out.lua --debug --timeout 120 --budget 45
```

- `--debug` จำเป็นถ้าอยากได้ไฟล์กลาง (chunk / protos) เก็บไว้ในโฟลเดอร์เดียวกับ output
  ถ้าไม่ใส่ ไฟล์กลางจะอยู่ในโฟลเดอร์ชั่วคราวและถูกลบ
- `--timeout` คือเพดานเวลาแต่ละรอบรัน, `--budget` คืองบเวลาที่สคริปต์ได้รันในกล่องทราย
  สคริปต์ใหญ่ ๆ ควรเผื่อไว้มากกว่าค่าเริ่มต้น

สิ่งที่ควรเห็นใน log:

```
[*] obfuscator: Luraph v15.2 (detected, 1.00)
[*] tracing ... (run 1)
[*] anti-tamper trap reached through function #5; disabling it and re-running
[*] script loadstring'd 1 new VM chunk(s); instrumenting and re-running
[+] result: out.lua
```

---

## 4. ไฟล์ที่ได้ และควรอ่านอันไหน

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `out.lua` | โค้ดที่ยกกลับแล้ว — อ่านตรงนี้ถ้าอยากได้ตรรกะ |
| `out.lua.chunk_<ขนาด>_<ไอดี>.luau` | **payload ชั้นใน** คือโปรแกรมจริง เปิดอ่านได้เลย string/URL/ชื่อ remote เป็นข้อความธรรมดา |
| `out.lua.protos.json` | รายการ proto (ฟังก์ชัน VM) พร้อม seq — ใช้เลือกจุดเริ่มเองตอนแกะไม่ครบ |
| `out.lua.strings.txt` | string ทั้งหมด (เมื่อใช้ `--strings`) |

ลำดับที่แนะนำ: เปิด `.chunk_*.luau` ก่อนเพื่อดูว่าโปรแกรมทำอะไร → ค่อยดู `out.lua` เพื่ออ่านตรรกะ

### payload เปิดเดี่ยว ๆ ไม่ได้ เป็นเรื่องปกติ

ถ้ารันไฟล์ `.chunk_*.luau` ตรง ๆ จะเจอ

```
invalid argument #1 to 'readu8' (buffer expected, got nil)
```

เพราะมันเป็นฟังก์ชันที่รอ buffer จากชั้นนอก ไม่ใช่บั๊ก — เนื้อหาในไฟล์ยังอ่านและวิเคราะห์ได้ครบ

---

## 5. สคริปต์ที่ล็อกกับเกม

อาการ: ผลออกมาเป็นเปลือกสั้น ๆ (~40 ฟังก์ชัน, `Path2D`, `DescendantAdded`) หรือ error ประมาณ
`invalid argument #1 to 'create' (size out of range)`

1. หา universe id จาก place id:
   `https://apis.roblox.com/universes/v1/places/<PlaceId>/universe`
2. เขียน `cfg.json`:
   ```json
   {"__superz_game_id": 10563114921, "__superz_place_id": 107778070777162}
   ```
3. ลองแบบเร็ว ๆ ก่อนด้วย `--no-devirt --cfg-json @cfg.json`
   ถ้า log ขึ้น `run status: finished` และมีโค้ดจริงออกมา = กุญแจถูก
4. แกะเต็ม แล้วถ้าได้ฟังก์ชันน้อยเกินไป ให้หาว่า payload เริ่มที่ seq ไหน:

   ```bash
   node deob.js เป้าหมาย.lua -o out.lua --debug --devirt-rounds 1 --cfg-json @cfg.json
   python tools/seqs.py out.lua.protos.json          # ดู "runs by seq"
   python tools/findproto.py out.lua.protos.json ชื่อที่รู้จัก
   ```

   เปลือกจะอยู่ seq ต้น ๆ แล้วกระโดดไป payload — เอา seq นั้นไปตั้ง

   ```bash
   DEVIRT_ROOT_SEQ=48 DEVIRT_ALL_FROM=48 DEVIRT_EXTRA_SEQS=47 \
   node deob.js เป้าหมาย.lua -o out.lua --debug --cfg-json @cfg.json --devirt-rounds 4
   ```
   (`DEVIRT_EXTRA_SEQS` ใช้เมื่อโค้ดส่วนที่หายไปอยู่ใน VM อีกกลุ่ม เช่น UI)

---

## 6. อ่านผลลัพธ์ให้ถูก

| เจอแบบนี้ | ความหมาย |
|---|---|
| `error("devirt: ...")` | บล็อกที่ยกไม่ได้ — เครื่องหมาย ไม่ใช่โค้ดจริง |
| `nil`, `(nil).X`, `if nil then` | ค่าที่ยังแก้ไม่ได้ **ไม่ใช่โค้ดตาย** ห้ามลบทิ้ง |
| `payload_fn_N` | ฟังก์ชันที่ถูกสร้างแต่ไม่มีโค้ดไหนอ้างถึง (N = ลำดับที่สร้าง) |
| ชื่ออย่าง `Players`, `localPlayer`, `TweenService` | ชื่อที่เดาจากการใช้งาน — ถูกต้องระดับใช้งานได้ ไม่ใช่ชื่อเดิมของคนเขียน |

---

## 7. เวลาช้า / ผลไม่ครบ ทำอย่างไร

| อาการ | ทางแก้ |
|---|---|
| `Python not found` | ติดตั้ง Python 3.10+ หรือตั้ง `PYTHON_BIN` |
| อยากเร็วที่สุด | `DEOB_FAST=1` และ `--devirt-rounds 1` |
| อยากครบที่สุด | `DEVIRT_BLOCK_STALL=8` `DEVIRT_ROUND_BUDGET=600` และเผื่อ `--timeout`/`--budget` เยอะขึ้น |
| ยังเหลือ `error("devirt: ...")` เยอะ | **รันซ้ำ** — ผลขึ้นกับ hash order จริง ๆ เคยเจอจาก 20 บล็อกเหลือ 0 |
| ไม่อยากให้มันเดาชื่อตัวแปร | `DEVIRT_NO_NAMES=1` |
| อยากเห็นทุกอย่างที่ดักได้ | `DEOB_RAW=raw.txt` แล้วรันใหม่ |
| `permission denied: bin/luau` | `chmod +x bin/luau bin/luau-ast` |
| สคริปต์เป็นตัวโหลดที่ต้องล็อกอิน/ใช้คีย์ | แกะไม่ได้ — ใช้ `--no-devirt` ดูพฤติกรรมแทน |

---

## 8. รันหลายไฟล์ทีเดียว

```bash
node deob.js โฟลเดอร์/                 # ทุกไฟล์ .lua/.luau ในโฟลเดอร์
node deob.js a.lua b.lua c.luau        # หลายไฟล์ (ผลแยกโฟลเดอร์ output/ ของแต่ละไฟล์)
```

ถ้าใส่หลายไฟล์ `-o` จะถูกเมิน (มีคำเตือนบอก)
