# Machine visit field guide — hospital day

Carry sheet for connecting analysers to `lis-bridge` + SanDose LIMS on site.
Companion to [`BRIDGE.md`](BRIDGE.md) (protocol details, mapping, API endpoints).
Everything here is about **the physical link and the ten settings** that decide
whether a result reaches the LIMS.

> Rule for the day: change nothing on the analyser before writing down the old
> value. A machine that was printing on paper for three years has settings that
> nobody remembers, and the lab cannot work without it tomorrow.

---

## 1. Bag / kit

| # | Item | Why |
|---|---|---|
| 1 | Laptop with `lis-bridge.exe` + Node/backend reachable | bridge runs here |
| 2 | **USB→RS232 adapter, FTDI FT232** (one spare) | most analysers are serial; CH340 clones drop bytes |
| 3 | DB9 **straight** M-F cable, 1.5 m & 3 m | analyser is DCE (rare, but then this is the one) |
| 4 | DB9 **null-modem** (cross) M-F cable, 1.5 m & 3 m | analyser is DTE like the PC — the common case |
| 5 | DB9 F→DB25 M adapter **and** DB25 null-modem | older Beckman / Hitachi / Abbott |
| 6 | DB9 gender changer + DB9 male-male (for the loop test) | when you must prove the port works |
| 7 | Short paperclip / jumper wire | tie RTS↔CTS when the analyser insists on handshake |
| 8 | Ethernet patch cable 3 m + small 5-port switch | ASTM/HL7 over TCP |
| 9 | RJ45 **rollover** (Cisco console) cable | some analysers expose serial on RJ45 |
| 10 | USB barcode scanner (HID) | register the sample fast on the LIMS side |
| 11 | Pen, this sheet, phone camera | photos of ports/menus are the real documentation |
| 12 | Multimeter | only to check the adapter's TX/RX idle level (−5…−12 V), never inside a running analyser |

Do **not** carry a USB-TTL (3.3 V) adapter for RS232 ports. Wrong electrical
layer, and it can kill a port.

---

## 2. The ten-minute procedure (per machine)

1. **Find the LIS/host port.** Back panel: `RS232` / `COM` / `HOST` / `LIS` /
   `LAN`. Note the connector type and how many pins are actually used.
   Photograph it. If the label says `LAN`/`HOST` and it is RJ45, you are doing
   TCP, not serial — go to §3.2.
2. **Open the communication menu** and write down every value before touching it
   (use the form in §6):
   `Baud rate · Data bits · Parity · Stop bits · Handshake/Flow · Host/LIS on-off ·
   Protocol (ASTM / HL7 / "LIS-1/LIS-2") · Sample-ID mode (barcode vs rack-pos) ·
   IP + port if TCP`.
3. **Cable up.** Try straight first if the analyser is labelled `DCE`, otherwise
   null-modem. Analyser DB9 is usually **male** on the machine and the PC side is
   male too, so you need a **female-female** null-modem cable (or F-F gender
   changers). This one detail wastes the most time.
4. **Watch the wire before blaming the LIMS.** Start the bridge with
   `include_details: true`, run one sample, and check `DataLog/*_Trace.txt`.
   Nothing at all → cable/baud/handshake. Garbage → baud or data bits/parity.
   Frames but no `Result/` line → protocol/host-mode on the analyser.
5. **One clean result file** must appear in `Result/YYYYMMDD_.txt` (§4).
6. **Scan + look at the UI:** Integrations → ASTM bridge → *Scan now*. Then check
   imported count, `unmapped`, and the red **Unlinked results** panel.
7. **Fix the two usual failures:** test code not in the master (map it from the
   card, no file editing) and sample barcode not registered (register the order,
   then re-scan).
8. **Second sample, done by the lab tech, not by you.** If the tech cannot repeat
   it, the machine is not integrated.

---

## 3. Cables, honestly

### 3.1 RS232 — the 90 % case

DB9 pinout on the analyser / PC:

| Pin | Signal | Note |
|---|---|---|
| 2 | RXD | data **into** this device |
| 3 | TXD | data **out of** this device |
| 5 | GND | always connect |
| 7 | RTS | request to send |
| 8 | CTS | clear to send |
| 1 / 4 / 6 | DCD / DTR / DSR | modem-control, often ignored by analysers |

* **Straight cable**: 2–2, 3–3, 5–5. Correct when one side is DCE.
* **Null-modem (cross)**: 2–3, 3–2, 5–5 (add 7–8 and 8–7, 1–4/6 if handshake is
  on). Correct when both sides are DTE — the usual analyser case.
* Framing defaults to try, in order: **9600 8N1, no flow control** → 9600 8N1 with
  RTS/CTS → 19200 8N1 → 4800 8N1 → **9600 7E1** (older Hitachi/Beckman designs).
  Only one of these produces readable text; the rest produce garbage or silence.
* Max ~15 m at 9600 baud with a shielded cable. Long run → TCP, not a longer cable.
* No data with the null-modem and the analyser's own settings unchanged? Loop the
  PC side: short pins 2–3 on the DB9 and type in a terminal — you should see your
  own characters. That separates "adapter/port dead" from "analyser silent".

### 3.2 Ethernet / TCP

* Straight patch cable into the lab switch; analyser and LIS PC in the same subnet,
  static addresses (no DHCP on analysers, please).
* Port is set **inside the analyser's host menu** — write down the exact value; the
  common range is 5000–6000 but never assume. Firewall on the lab PC must allow
  inbound on that port.
* Some machines offer ASTM over TCP *or* HL7 over MLLP. Pick **ASTM** — that is
  what the bridge speaks. Confirm the protocol dropdown, not just the IP.
* `HOST`/`LIS` RJ45 that is actually serial: try the rollover cable and 9600 8N1
  before assuming a network problem.

### 3.3 What the bridge expects at the end

One line per test in `Result/YYYYMMDD_.txt`:

```
LabNo:BAR00517,Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_CREAT(ENZ),
Suffix:,Reading:1.27,Result:,EntryDate:20261125103301,CompanyId:467,
Units:mg/dL,RefRange:0.7-1.1,Flag:H
```

`Units`/`RefRange`/`Flag` need `include_details: true` in `config.yaml`. Without
them imports still work, but flags then depend on the LIMS reference range only.

---

## 4. Starting settings per family

Starting points for the **first** attempt. Verify on the machine — the menu wins.
"LIS menu" names differ per firmware; what you are looking for is the
communication/host block and the ASTM/HL7 selector.

| Family / examples | Port | Typical serial | Host mode name you'll see | Watch out |
|---|---|---|---|---|
| Erba (EM 200, XL 640, Chem 7) | DB9 | 9600 8N1, no flow | `LIS` / `Host` | test codes are short (`GLU`, `CREA`) |
| Mindray (BS-230/240/480, BC-5150/6800) | DB9 or LAN | 9600 8N1 | `LIS` / `Communication` | rack/position vs barcode sample-ID mode |
| Sysmex (KX-21, XP-100, XN-series) | DB9 or `HOST` RJ45 | 9600 8N1 | `Host` / `Online` | XN may be HL7-over-TCP only — check the protocol list |
| Beckman Coulter (AU480/680, Access 2) | DB9 / DB25 | 9600 8N1 | `Host` / `LIS` | older units want 7E1 |
| Roche (cobas c311, e411, Integra) | DB9 / LAN | 9600 8N1 | `eLab`/`eLA` or `ASTM` | host query must be enabled per test |
| Abbott (Architect ci4100, Alinity) | DB9 / LAN | 9600 8N1 | `LIS` / `Host` | sends results only after "Release" |
| Horiba (Pentra 60/80/400) | DB9 | 9600 8N1 | `Host` | needs the LIS link enabled per module |
| Transasia (XL-1000, Erba-made) | DB9 | 9600 8N1 | `LIS` | same as Erba family |
| Tosoh (AIA-360/900) | DB9 | 9600 8N1 | `Host` | often 7E1 on older builds |
| Snibe / Maglumi, Getein, iChroma | DB9 / LAN | 9600 8N1 | `LIS` | some only do HL7 — check before buying adapters |
| Bio-Rad (D-10, Variant II) | DB9 | 9600 8N1 | `Host` / `LIS` | result text is wide, keep `Suffix` empty |
| Nihon Kohden (MEK, Celltac) | DB9 | 9600 8N1 | `Host` | histograms are not results, ignore them |
| **ASTIRA CX400 (already wired)** | COMx / TCP :5000 | **9600 8N1** | `LIS` | known-good: `Machine_ID: ASTIRA_CMS-467`, params `CREAT(ENZ)`, `UREA`, `GLU`, … — seeded |

If a family is not listed, use the discovery sheet in §5 rather than guessing.

---

## 5. Unknown model on the spot (SPBM, or anything new)

Do these five things in order and you can finish the integration from the office:

1. **Identify it exactly**: brand plate photo + model + firmware version from the
   service/about screen. "SPBM" alone is not enough — there are several OEM
   badges on the same firmware.
2. **Port census**: every connector on the back, labelled or not. Photo, and note
   which ones have a cable already.
3. **Settings page photo**: the communication/LIS screen in full, before any
   change.
4. **One real printout** (paper or PDF) of a patient result, so the parameter
   spelling is exact — `CREAT(ENZ)` vs `CREA` is the difference between an import
   and an unmapped row.
5. **A raw capture**: bridge trace file, or a terminal log at the analyser's
   settings, from one sample. That single file is enough to write the parser.

Then: register one sample, keep the cable as-is, and leave a note in §6 saying what
still fails. Do not "fix" a machine by reinstalling its software on site.

---

## 6. On-site record (fill one per machine)

```
Hospital / lab : ______________________________________   Date: ____________
Machine        : ______________________  Model: ________  S/N: ______________
Department     : ______________________  Tests sent: ________________________
Port used      : [ ] DB9  [ ] DB25  [ ] RJ45-serial  [ ] LAN  [ ] USB
Cable          : [ ] straight  [ ] null-modem  [ ] adapter: ______________
Baud / bits / parity / stop : ______ / ____ / ____ / ____
Flow control   : [ ] none  [ ] RTS-CTS  [ ] XON-XOFF
Protocol       : [ ] ASTM  [ ] HL7  [ ] other: __________
Host/LIS mode  : [ ] off → on      Sample ID: [ ] barcode  [ ] rack-pos
IP / port (TCP): ____________________ / ______
Original settings (before change): ________________________________________
Bridge config  : machine.id = ______________  mode = [ ] serial [ ] tcp
First sample   : LabNo ____________  imported ____  unmapped ____  unlinked ____
Second sample by lab tech : [ ] ok   [ ] failed because _____________________
Photos taken   : [ ] port  [ ] settings  [ ] printout  [ ] trace
Open issues    : __________________________________________________________
```

---

## 7. Do / don't

* **Do** register the sample in the LIMS *before* the run — an unlinked result is a
  stored value nobody can report on.
* **Do** keep `BRIDGE_UNKNOWN_TESTS=skip` at a hospital. `create` is for a pilot
  machine only; it lets an unknown parameter create a billable test master.
* **Do** leave the bridge running before the first sample, and re-run one sample
  after any settings change.
* **Don't** edit `Result/*.txt` by hand to "make it work" — fix the mapping instead.
* **Don't** delete `BRIDGE_STATE_FILE` casually: that re-imports every historical
  line in the folder.
* **Don't** change units or reference ranges on the analyser to match the LIMS.
  Units come across in the line; ranges live in the test master (or `BRIDGE_MAP_FILE`
  seeds them for `ASTIRA_CMS-467`).
* **Don't** leave a machine half-configured "for later" without writing it in §6 —
  the next person will not know which side was changed.
