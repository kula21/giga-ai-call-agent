# ZA AI AGENTA — postavljanje na novi računar

Ti si AI agent na **novom Windows računaru**. Cilj: podići ovaj projekat (AI CALL AGENT —
telefonska AI sekretarica za Giga.ba) tako da radi **lokalno** i da AI govori u pozivu.

Projekat: <https://github.com/kula21/giga-ai-call-agent> (javan repo, kloniranje ne traži prijavu).

---

## 1. Šta korisnik mora dati (ti ne možeš sam)

**`GEMINI_API_KEY`** — Google Gemini API ključ. **Nije u repou i ne smije u njega ući.**

- Korisnik ga pravi na <https://aistudio.google.com/apikey> (besplatno, 1 minuta)
- Format: počinje sa `AQ.` ili `AIza`, ~40–55 znakova
- **Zamoli korisnika da ti ga pošalje**, pa ga upiši u `.env` (vidi korak 4)
- Nikad ga ne stavljaj u git, u commit, ni u fajl koji se commituje

Ostale vrijednosti u `.env` (`DASHBOARD_PASSWORD=8730`, `ARI_PASSWORD`, portovi) **već postoje**
u `.env.example` — njih ne treba tražiti od korisnika.

---

## 2. Instalacije (redom, svaka mora proći)

```powershell
# PowerShell kao administrator
wsl --install -d Ubuntu
winget install --id OpenJS.NodeJS.LTS -e
Restart-Computer
```

Poslije restarta Ubuntu traži UNIX korisnika i lozinku (korisnik ih sam upiše).

Provjera: `node -v` mora biti **v22.12+**, `wsl -l -v` mora pokazati `VERSION 2`.

```powershell
wsl -d Ubuntu
```

```bash
sudo apt update && sudo apt install -y asterisk
asterisk -V          # mora biti 22.x
exit
```

---

## 3. Kod

```powershell
cd C:\
# ako git postoji:
git clone https://github.com/kula21/giga-ai-call-agent.git giga-ai-call-agent
# ako ne: skini https://github.com/kula21/giga-ai-call-agent/archive/refs/heads/master.zip i raspakuj u C:\giga-ai-call-agent
```

Folder mora biti **na lokalnom disku** (ne OneDrive, ne mrežni disk).

---

## 4. `.env` — jedini korak koji traži ključ

```powershell
cd C:\giga-ai-call-agent
copy .env.example .env
notepad .env
```

Upiši **samo** ovu liniju (vrijednost od korisnika):

```
GEMINI_API_KEY=<ključ koji ti je korisnik dao>
```

Sačuvaj. Provjeri da Notepad nije napravio `.env.txt`:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && grep -c '^GEMINI_API_KEY=AQ\|^GEMINI_API_KEY=AIza' .env"
# mora pisati: 1
```

> `.env` je u `.gitignore` i nije praćen gitom. **Ne dodavaj ga u git** — Google automatski
> opoziva Gemini ključeve koji se pojave na GitHubu (to se već desilo jednom).

---

## 5. Zavisnosti i pokretanje

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/gateway && npm install"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/dashboard && npm install && npm run build"

powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\apply-wsl-config.ps1
wsl --shutdown
# sačekaj 10 s

powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1
```

Očekivano: `Asterisk: RADI`, `Gateway: RADI`, dashboard na <http://127.0.0.1:3007> (šifra `8730`).

Baza je prazna na novom računaru — napuni je:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/sync-catalog.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/seed-rules.sh"
```

---

## 6. Provjera da AI govori (obavezno)

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-key.sh"
```

Sve četiri stavke moraju biti ✓. Zatim:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/test-latency.sh"
```

Mora pisati `PRVI GLAS: ... ms` (broj < 3000). Tek tada poziv na **600** ima glas.

Telefon: MicroSIP → server `127.0.0.1`, port `5160`, korisnik `1001`, lozinka `giga-dev-1001`.

---

## 7. Poznate greške i šta znače

| Simptom | Uzrok | Rješenje |
|---|---|---|
| `Nije detektovan odlazni audio u 10 s` | poziv se digao, ali Gemini ne vraća ton | `bash scripts/check-key.sh` — pokazuje koji od tri koraka pada |
| `API key not valid` u logu | ključ opozvan ili pogrešno prekopiran | novi ključ, upiši u `.env`, restartuj gateway |
| `402 prepayment credits are depleted` | na Google nalogu **nema kredita** | korisnik dodaje sredstva na aistudio.google.com/projects ili koristi drugi nalog |
| `Gateway NE RADI` | ključ ili ARI lozinka | `wsl bash -lc "tail -30 /mnt/c/giga-ai-call-agent/.runtime/gateway.log"` |
| MicroSIP se ne registruje | WSL mreža | `scripts/apply-wsl-config.ps1` + `wsl --shutdown`, ili IP iz `bash scripts/wsl-net.sh` |
| AI utihne u sred razgovora | veza prema Gemini-ju | kod se sam ponovo spaja (do 3 puta); u logu: `ponovno spajam Gemini` |
| AI „zaboravi" podatke u narudžbi | model pošalje samo novi podatak | kod spaja podatke na serveru (`order_drafts`) — restartuj gateway da se primijeni |
| Rekla „nemamo" a artikal postoji | pretraga preuska | kod sad radi opuštenu pretragu i nudi slično; test: `bash scripts/test-relevance.sh` |
| AI ne prestaje kad je prekinem | lokalni prag prekida | u `.env` provjeri `AUDIO_LOCAL_BARGE_IN=1`; ako se prekida sama od sebe → `AUDIO_BARGE_IN_DB=-25`; test: `bash scripts/test-bargein.sh` |
| AI čita predugo (spisak proizvoda) | prompt v13 | prompt se sam osvježi pri restartu gateway-a; provjeri `promptVersion` = 13 |
| Dashboard prazan | nije buildan | `cd dashboard && npm run build` |
| `npm install` puca | projekat na OneDrive/mreži | premjesti na `C:\` |
| Katalog 0 proizvoda | nije pokrenut sync | `bash scripts/sync-catalog.sh` |

Ako ništa ne pomogne, jedan ispis svega:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/diagnose.sh"
```

---

## 8. Pravila kojih se drži

- **Nikad** ne komituj `.env`, bazu (`data/*.db`) ni snimke poziva
- Ne diraj portove **3000** i **3002** (drugi programi na računaru)
- Gateway je na `4001`, dashboard na `3007`, Asterisk SIP na `5160` (ne 5060)
- Dashboard u produkciji: `npm run serve` (nikad `npm run dev` na Windowsu — pravi beskonačno osvježavanje)
- Detalji: `docs/SETUP-NEW-PC.md` (instalacija), `docs/REMOTE-ACCESS.md` (pristup sa drugog PC-a),
  `docs/ARCHITECTURE.md` (kako sve radi)
