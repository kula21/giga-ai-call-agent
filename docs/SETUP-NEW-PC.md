# Novi računar od nule — kompletno uputstvo

Za računar na kojem **nema ničega** (svjež Windows). Nema prijave, nema GitHub naloga,
nema USB-a. Sve se instalira i sve radi **lokalno** na tom računaru.

Repo je javan: <https://github.com/kula21/giga-ai-call-agent>

> **Šta ćeš dobiti na kraju:** vlastiti Asterisk (telefonija), vlastiti AI gateway (Gemini),
> vlastiti dashboard sa bazom — sve na tom jednom računaru, na `127.0.0.1`.
> Internet treba samo za: instalacije (jednom), Gemini i povlačenje kataloga.

---

## Šta se instalira i zašto

| Program | Zašto | Kako |
|---|---|---|
| **WSL2 + Ubuntu** | tu živi Asterisk (Windows ne može da ga vrti kako treba) | `wsl --install -d Ubuntu` |
| **Asterisk** (u Ubuntu-u) | prima SIP pozive, spaja ih sa AI | `sudo apt install asterisk` |
| **Node.js 22+** | gateway i dashboard | `winget install OpenJS.NodeJS.LTS` |
| *(opciono)* **MicroSIP** | telefon sa kojim zoveš AI | microsip.org.ua |

Sve ostalo (katalog, pravila, baza) dolazi iz projekta.

---

## KORAK 1 — Instaliraj WSL2 i Node.js

Otvori **PowerShell kao administrator**
(Start → ukucaj `PowerShell` → desni klik → *Run as administrator*):

```powershell
wsl --install -d Ubuntu
winget install --id OpenJS.NodeJS.LTS -e
```

Prva komanda može potrajati 5–10 minuta i traži **restart računara**.

```powershell
Restart-Computer
```

**Poslije restarta** otvoriće se Ubuntu prozor i tražiti:
- `Enter new UNIX username:` → ukucaj npr. `giga` (malim slovima)
- `New password:` → ukucaj lozinku (ne vidi se dok kucaš — to je normalno), pa ponovi

Ako se Ubuntu nije sam otvorio, pokreni ga iz Start menija (ikona *Ubuntu*).

### Provjera

Otvori **novi** PowerShell (običan, ne admin) i ukucaj:

```powershell
node -v
```

Mora pisati **v22.12** ili novije (npr. `v24.12.0`). Ako piše starije ili „not recognized" —
zatvori PowerShell, otvori ga ponovo; ako i dalje ne radi, pokreni instalaciju Node-a ponovo.

```powershell
wsl -l -v
```

Mora pisati `Ubuntu` i `VERSION 2`. Ako piše `1` → `wsl --set-version Ubuntu 2`.

---

## KORAK 2 — Asterisk u Ubuntu-u

U PowerShellu:

```powershell
wsl -d Ubuntu
```

Sad si u Linux terminalu. Ukucaj:

```bash
sudo apt update
sudo apt install -y asterisk
asterisk -V
```

Zadnja komanda mora vratiti **Asterisk 22.x**.
Ako pita lozinku — to je ona koju si postavio u koraku 1.

Izađi iz Ubuntu-a:

```bash
exit
```

> Ne brini za sistemski Asterisk na portu 5060 — ovaj projekat diže **svoju** instancu na
> portu **5160** sa svojom konfiguracijom u `.runtime/`. Ne dira sistemski.

---

## KORAK 3 — Skini projekat (bez prijave)

U browseru otvori:

```
https://github.com/kula21/giga-ai-call-agent/archive/refs/heads/master.zip
```

Sačekaj da se skine (~3 MB), pa **desni klik → Extract All** i raspakuj u:

```
C:\giga-ai-call-agent
```

> Važno: **ne** u OneDrive, **ne** na mrežni disk. SQLite i `npm` se kvare na takvim diskovima.
> Ako ZIP napravi folder `giga-ai-call-agent-master`, preimenuj ga u `giga-ai-call-agent`.

### Provjera

U folderu `C:\giga-ai-call-agent` mora biti:
- `scripts\`, `gateway\`, `dashboard\`, `asterisk\`, `docs\`
- `.env.example` (šablon; `.env` praviš sam u KORAKU 3b)

---

## KORAK 3b — Napravi `.env` (ključevi)

`.env` **nije** u repou — namjerno. Google automatski opoziva Gemini ključeve koji se pojave
na GitHubu, pa ključ mora ostati samo na računaru.

```powershell
cd C:\giga-ai-call-agent
copy .env.example .env
notepad .env
```

U Notepad-u popuni **dvije** linije i sačuvaj (Ctrl+S):

```
GEMINI_API_KEY=AIza...              ← tvoj ključ sa https://aistudio.google.com/apikey
DASHBOARD_PASSWORD=8730             ← šifra za ulaz u panel
```

Ostalo ostavi kako je (`FIREBASE_ENABLED=0`, portovi, model).

> Ovaj fajl **nikad** ne stavljaj na GitHub. Ako ga slučajno dodaš, Google će ključ opozvati
> u roku od sat vremena i AI će prestati da govori.

---

## KORAK 4 — Instaliraj zavisnosti (2–4 min)

U PowerShellu:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/gateway && npm install"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/dashboard && npm install && npm run build"
```

Druga komanda **mora** završiti sa `✓ Compiled successfully`. Ako pukne — vidi KORAK 10.

---

## KORAK 5 — WSL mreža (da SIP radi na 127.0.0.1)

```powershell
powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\apply-wsl-config.ps1
wsl --shutdown
```

Sačekaj 10 sekundi. (Skripta uključuje `networkingMode=mirrored` u `.wslconfig` i pravi
sigurnosnu kopiju starog fajla.)

---

## KORAK 6 — Pokreni sve

```powershell
powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1
```

Očekivani ispis:

```
Projekat: C:\giga-ai-call-agent  ->  /mnt/c/giga-ai-call-agent
Asterisk:  RADI (22.x)
Gateway:   RADI   http://127.0.0.1:4001
Dashboard RADI -> otvaram http://127.0.0.1:3007
```

Ako piše `Gateway NE RADI` → KORAK 10.

---

## KORAK 7 — Napuni bazu (prvi put obavezno)

Baza se **ne** prenosi sa starog računara (u njoj su podaci kupaca). Zato je na novom
računaru prazna — napuni je:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/sync-catalog.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/seed-rules.sh"
```

Prva traje ~30 s i na kraju piše **3706 proizvoda, 279 kategorija**.
Druga upiše **7 pravila** (dostupnost, popust, dostava, adresa, narudžba...).

### Provjera da sve stoji

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/status.sh"
```

Mora pisati: `Asterisk: RADI`, `Gateway: RADI`, `katalog 3706`, ekstenzije `1001/1002/2001`.

---

## KORAK 8 — MicroSIP (telefon)

1. Skini sa <https://www.microsip.org/downloads> i instaliraj
2. **Add account**:

| Polje | Vrijednost |
|---|---|
| SIP Server | `127.0.0.1` |
| SIP Proxy | *(prazno)* |
| Username | `1001` |
| Domain | `127.0.0.1` |
| Password | `giga-dev-1001` |

3. Ako se ne registruje (nema zeleno), upiši WSL adresu umjesto `127.0.0.1`:

```powershell
wsl bash -lc "bash /mnt/c/giga-ai-call-agent/scripts/wsl-net.sh"
```

4. Pozovi **600** i reci: „Zanima me pulsar komoda, koja je cijena?"

---

## KORAK 9 — Dashboard

Otvori <http://127.0.0.1:3007>
Šifra: **8730** (u `.env`, `DASHBOARD_PASSWORD`)

Šta provjeriti:
1. **Live test** — vidi se status Asteriska, SIP registracija, model `gemini-2.5-flash-native-audio-latest`
2. **Pozivi** — transkript zadnjeg poziva (tačno napisan, sa č/ć/š/ž)
3. **Narudžbe** — ako si naručio u pozivu, tu je sa adresom i popustom
4. **Pravila** — 7 pravila

---

## KORAK 10 — Ako nešto ne radi

| Simptom | Uzrok | Rješenje |
|---|---|---|
| `wsl` nije prepoznat | nisi restartovao poslije `wsl --install` | restartuj računar |
| `node -v` < 22.12 ili „not recognized" | Node nije ušao u PATH | zatvori/otvori PowerShell; ako ne pomogne reinstaliraj Node |
| `asterisk: command not found` | nije instaliran u Ubuntu | `wsl -d Ubuntu` → `sudo apt install -y asterisk` |
| `Gateway NE RADI` | najčešće ključ ili ARI lozinka | `wsl bash -lc "tail -30 /mnt/c/giga-ai-call-agent/.runtime/gateway.log"` |
| u logu piše `401`/`API key` | Gemini ključ u `.env` nije važeći | novi ključ na aistudio.google.com → zamijeni u `.env` → restart |
| `Asterisk ne odgovara` | port 5160 zauzet ili Asterisk pao | `wsl bash -lc "ss -lunp \| grep 5160"` — ako je zauzet, ugasi drugu instancu |
| Dashboard bijel / prazan | nije buildan | `wsl bash -lc "cd /mnt/c/giga-ai-call-agent/dashboard && npm run build"` |
| Dashboard traži šifru, ne prima | pogrešna šifra | u `.env` `DASHBOARD_PASSWORD=8730` |
| MicroSIP se ne registruje | WSL mreža | KORAK 5 pa `wsl --shutdown`; ili upiši IP iz `wsl-net.sh` |
| Poziv se spaja, nema zvuka | RTP/audio podešavanja | provjeri da je `.env` `AUDIO_HALF_DUPLEX` prazno/0; u logu traži `NIJE STIGAO NIJEDAN audio paket` |
| `npm install` puca | projekat na OneDrive/mreži | premjesti na `C:\` |
| Katalog 0 proizvoda | nije pokrenut sync | `bash scripts/sync-catalog.sh` |

---

## Svakodnevno korištenje

**Upali:**
```powershell
powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1
```

**Ugasi** (u Ubuntu terminalu):
```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/dev.sh stop"
```
pa zatvori prozor dashboarda (ili `Stop-Process -Name node`).

---

## Kako je sve povezano

```
MicroSIP (Windows)
      │ SIP 5160 / RTP 12000-12199 (127.0.0.1)
      ▼
Ubuntu (WSL2)
  Asterisk 22 ──── Audio (RTP) ────►  Gateway (Node, port 4001)
      ▲                                     │
      │                                     ├─► Gemini Live (AI glas)
      └──── 600 = AI razgovor               ├─► SQLite (katalog, pozivi, narudžbe, pravila)
                                            └─► giga.ba (javni katalog)
Dashboard (Next.js, port 3007) ── /api/gw ──► Gateway
```

---

## Šta je u ZIP-u, a šta ne

| U repo-u (javan) | Nije u repo-u |
|---|---|
| sav kod, skripte, Asterisk konfiguracija | **`.env`** — pravi se iz `.env.example` (KORAK 3b) |
| `.env.example` (šablon bez ključeva) | `data/giga-voice.db` — pravi se lokalno (KORAK 7) |
| `data/knowledge.json` (tekstovi o dostavi...) | `node_modules` (instaliraju se) |
| `docs/` — sva uputstva | |

> Ključ ostaje samo na računaru. Repo može biti javan — bez `.env` u njemu nema ničega tajnog.
> Ako ikad posumnjaš da je ključ procurio: novi na <https://aistudio.google.com/apikey>,
> zamijeni u `.env`, restartuj gateway (`bash scripts/gateway-start.sh stop && bash scripts/gateway-start.sh`).
