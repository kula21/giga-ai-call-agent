# Postavljanje na novi računar — od nule do radnog poziva

Ovo je jedini dokument koji treba za prelazak na drugi računar. Sve ostalo je u kodu i u skriptama.

Projekat: `https://github.com/kula21/giga-ai-call-agent` (javni repo, kloniranje ne traži prijavu).

---

## 0. Šta prenijeti sa starog računara

| Šta | Odakle | Zašto |
|---|---|---|
| **Baza** `giga-voice.db` | u WSL-u: `/home/<korisnik>/giga-data/giga-voice.db` | katalog, pozivi, narudžbe, pravila |
| **`.env`** | `E:\giga-ai-voice\.env` | ključ i sve postavke (nije u gitu) |
| **Snimke** (ako trebaju) | `/home/<korisnik>/giga-data/recordings/` | arhiva razgovora |
| Kod | git klon (korak 3) | — |

Kopiranje baze sa starog računara (u WSL-u starog računara):

```bash
cd /home/<korisnik>/giga-data
sqlite3 giga-voice.db "PRAGMA wal_checkpoint(TRUNCATE);"
cp giga-voice.db /mnt/c/Users/<windows-korisnik>/Desktop/giga-voice.db
cp -r recordings /mnt/c/Users/<windows-korisnik>/Desktop/recordings
```

Na novom računaru se ti fajlovi vraćaju u `/home/<novi-korisnik>/giga-data/`.

> **Nikad ne kopirati bazu na `C:\` i puštati je odatle.** Windows disk preko `/mnt/c` (9p) kvari
> SQLite (`database disk image is malformed`). Baza mora živjeti na Linux disku.

---

## 1. Instalacije (svaka mora proći)

```powershell
# PowerShell kao administrator
wsl --install -d Ubuntu
winget install --id OpenJS.NodeJS.LTS -e
Restart-Computer
```

Poslije restarta Ubuntu traži UNIX korisnika i lozinku (korisnik ih upisuje).

Provjere:

```powershell
node -v            # mora biti v22.12 ili noviji
wsl -l -v          # mora pokazati VERSION 2
```

Asterisk u WSL-u:

```bash
wsl -d Ubuntu
sudo apt update && sudo apt install -y asterisk sqlite3
asterisk -V        # mora biti 22.x
exit
```

---

## 2. Kod

```powershell
cd C:\
git clone https://github.com/kula21/giga-ai-call-agent.git giga-ai-call-agent
```

Folder mora biti **na lokalnom disku** (`C:\`), ne na OneDrive-u ni mrežnom disku.

---

## 3. `.env` — jedini korak koji traži ključ

```powershell
cd C:\giga-ai-call-agent
copy .env.example .env
notepad .env
```

Upiši najmanje ovo:

```
GEMINI_API_KEY=<ključ sa aistudio.google.com/apikey>
DB_PATH=/home/<novi-korisnik>/giga-data/giga-voice.db
AUDIO_RECORD_DIR=/home/<novi-korisnik>/giga-data/recordings
AUDIO_RECORD_CALLS=1
GIGA_CATALOG_REFRESH_MINUTES=60
DASHBOARD_PASSWORD=8730
```

> Putanja `DB_PATH` mora biti **Linux putanja** (`/home/...`). Windows putanja se odbija namjerno.

Ako prenosiš postojeći `.env` sa starog računara, provjeri da `DB_PATH` pokazuje na **novo**
korisničko ime u WSL-u.

Provjera da Notepad nije napravio `.env.txt`:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && ls -la .env* && grep -c '^GEMINI_API_KEY=' .env"
# mora pisati: 1
```

`.env` je u `.gitignore`. **Ne komituj ga** — Google automatski opoziva ključeve objavljene na GitHubu.

---

## 4. Baza

### Ako prenosiš postojeću bazu

```powershell
wsl bash -lc "mkdir -p ~/giga-data && cp /mnt/c/Users/<windows-korisnik>/Desktop/giga-voice.db ~/giga-data/ && ls -la ~/giga-data"
wsl bash -lc "sqlite3 ~/giga-data/giga-voice.db 'PRAGMA integrity_check;'"
# mora pisati: ok
```

Snimke (ako ih prenosiš):

```powershell
wsl bash -lc "cp -r /mnt/c/Users/<windows-korisnik>/Desktop/recordings ~/giga-data/ 2>/dev/null; ls ~/giga-data"
```

### Ako počinješ od nule

Baza se pravi sama pri prvom pokretanju; katalog i pravila se pune skriptama (korak 6).

---

## 5. Zavisnosti i pokretanje

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/gateway && npm install"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/dashboard && npm install && npm run build"

powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\apply-wsl-config.ps1
wsl --shutdown
```

Sačekaj desetak sekundi, pa pokreni sve:

```powershell
powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1
```

Očekivano na kraju:

```
Asterisk:  RADI (22.x)
Gateway:   RADI   http://127.0.0.1:4001
Dashboard: RADI   http://127.0.0.1:3007   (šifra 8730)
```

Poslije restarta računara dovoljna je samo zadnja komanda (`start.ps1`).

---

## 6. Ako je baza nova — napuni je

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/sync-catalog.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/seed-rules.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && DB_PATH=~/giga-data/giga-voice.db node gateway/src/cli/seed-sales-rules.ts"
```

Prva skripta puni katalog (3.700+ proizvoda), druge dvije prodajna pravila.

---

## 7. Provjere prije prvog poziva

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/verify.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-key.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/test-latency.sh"
```

- `verify.sh` → `radi: 11, ne radi: 0`
- `check-key.sh` → sve četiri ✓
- `test-latency.sh` → `PRVI GLAS: … ms` (manje od 3000)

Telefon (MicroSIP): server `127.0.0.1`, port **5160**, korisnik `1001`, lozinka `giga-dev-1001`,
pa poziv na **600**. AI mora govoriti.

---

## 8. Spremanje i vraćanje tajni (bez git-a)

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/secrets-pack.sh"
# pravi arhivu u .runtime/ koju možeš prenijeti na drugi računar
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/secrets-unpack.sh"
```

---

## 9. Kad dođu podaci za 3CX

U `.env` upiši:

```
THREECX_HOST=giga.3cx.hr
THREECX_PORT=5060
THREECX_EXT=9001
THREECX_AUTHID=9001
THREECX_PASS=<lozinka>
THREECX_RED=800
```

Pa:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/3cx-enable.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/ast-cli.sh 'pjsip show registrations'"
```

Mora pisati `3cx … Registered`. Vraćanje na staro: `bash scripts/3cx-enable.sh disable`.

Asterisk čita konfiguraciju **direktno iz projekta** (`asterisk/`), pa nema kopiranja u `/etc`.

---

## 10. Poznate greške

| Simptom | Uzrok | Rješenje |
|---|---|---|
| `database disk image is malformed` | baza na Windows disku | prebaci bazu u `/home/<korisnik>/giga-data/` i popravi `DB_PATH` |
| `API key not valid` | ključ opozvan ili pogrešno prekopiran | novi ključ u `.env`, restart gateway-a |
| `402 prepayment credits are depleted` | nema kredita na Google nalogu | drugi nalog ili dopuna kredita |
| `Gateway NE RADI` | ključ ili ARI lozinka | `wsl bash -lc "tail -30 /mnt/c/giga-ai-call-agent/.runtime/gateway.log"` |
| MicroSIP se ne registruje | WSL mreža | `scripts/apply-wsl-config.ps1` + `wsl --shutdown`, pa `start.ps1` |
| AI ne govori, ali gateway radi | ključ ili model | `bash scripts/check-key.sh` |
| AI utihne u sred razgovora | veza ka Gemini-ju | sam se reconnect-uje do 3 puta (log: `ponovno spajam`) |
| AI čita predugo / ponaša se staro | stari prompt | restart gateway-a; `promptVersion` mora biti **44** |
| Dashboard prazan | nije buildan | `cd dashboard && npm run build` |
| `npm install` puca | projekat na OneDrive-u | premjesti na `C:\` |
| Katalog 0 proizvoda | nije pokrenut sync | `bash scripts/sync-catalog.sh` |
| Snimke se ne prave | `AUDIO_RECORD_CALLS=0` ili nema foldera | postavi `AUDIO_RECORD_CALLS=1`, folder se pravi sam |
| Registracija ka 3CX ne prolazi | pogrešna lozinka/port/mreža | `bash scripts/ast-cli.sh 'pjsip show registrations'` + `.runtime/asterisk-console.log` |

Sve odjednom:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/diagnose.sh"
```

---

## 11. Pravila

- Portovi: gateway **4001**, dashboard **3007**, SIP **5160** (ne 5060), ARI **8090** (samo localhost).
- Ne dirati portove **3000** i **3002** (drugi programi na računaru).
- Dashboard u produkciji: `npm run serve` (nikad `npm run dev` na Windowsu).
- Nikad ne komituj `.env`, bazu ni snimke.
- Model za govor je `gemini-2.5-flash-native-audio-latest`; drugi modeli se spajaju ali ne daju zvuk —
  zato su blokirani u kodu.
- Windows računar mora biti uključen (Asterisk i gateway rade u WSL-u).
