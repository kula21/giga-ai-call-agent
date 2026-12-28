# ZA AI AGENTA — postavljanje na novi Windows računar

Ti si AI coding agent na **novom Windows računaru**. Tvoj zadatak je da podigneš projekat
**AI CALL AGENT** (telefonska AI sekretarica za Giga.ba) tako da sve radi **lokalno** i da AI
govori u pozivu.


> **OBAVEZA ZA SVAKU BUDUĆU IZMJENU (za AI agenta koji radi na ovom projektu):**
> Nakon svake izmjene koda, pravila ili podešavanja — **obavezno**:
> 1. ažuriraj ovaj fajl (novo ponašanje, nove skripte, novi brojevi, nove greške),
> 2. ako se promijenio sistemski prompt, podigni `promptVersion`,
> 3. provjeri (`verify.sh`, `test-relevance.sh`, `test-order.sh`, `check-catalog.sh`),
> 4. `git commit` + `git push`.
>
> Ovaj fajl je **jedini** dokument za postavljanje na novi računar — drugi AI agent na novom PC-u
> čita njega i po njemu podiže sistem. Ako nešto nije u njemu, na novom PC-u se neće znati.

Projekat: `https://github.com/kula21/giga-ai-call-agent` (javni repo, kloniranje ne traži prijavu).

Radni folder na novom računaru: `C:\giga-ai-call-agent` (u WSL-u: `/mnt/c/giga-ai-call-agent`).

---

## 0. Šta moraš tražiti od korisnika (jedina stvar koju ne možeš sam)

**`GEMINI_API_KEY`** — Google Gemini API ključ:

- pravi se na <https://aistudio.google.com/apikey> (besplatno, 1 minuta)
- počinje sa `AIza…` ili `AQ.…`, dužina 39–55 znakova
- **nikada ne smije u git** — Google automatski opoziva objavljene ključeve

Ako korisnik ima **stari računar** sa ovim projektom, traži i ovo (prenos podataka, dio 4):

- `~/giga-data/giga-voice.db` (baza: katalog, pozivi, narudžbe, pravila)
- `.env` (sve postavke)
- `~/giga-data/recordings/` (snimke, opcionalno)

Sve ostalo (lozinke portova, ARI, dashboard) već postoji u `.env.example`.

---

## 1. Instalacije — svaka mora proći prije sljedeće

```powershell
# PowerShell kao administrator
wsl --install -d Ubuntu
winget install --id OpenJS.NodeJS.LTS -e
Restart-Computer
```

Poslije restarta Ubuntu traži UNIX korisnika i lozinku — **korisnik ih upisuje** (ne ti).

Provjeri:

```powershell
node -v            # mora biti v22.12 ili noviji
wsl -l -v          # mora pokazati VERSION 2
```

Asterisk i sqlite3 u WSL-u:

```bash
wsl -d Ubuntu
sudo apt update && sudo apt install -y asterisk sqlite3
asterisk -V        # mora biti 22.x
exit
```

> Ako `apt` traži lozinku za `sudo`, zamoli korisnika da otkuca tu jednu komandu.

---

## 2. Kod

```powershell
cd C:\
git clone https://github.com/kula21/giga-ai-call-agent.git giga-ai-call-agent
```

Provjeri da folder **nije** na OneDrive-u ni na mrežnom disku (SQLite i `npm` pucaju na mreži).

---

## 3. `.env`

```powershell
cd C:\giga-ai-call-agent
copy .env.example .env
notepad .env
```

Upiši najmanje ovo (ostalo ostavi kako je u `.env.example`):

```
GEMINI_API_KEY=<ključ od korisnika>
DB_PATH=/home/<WSL-korisnik>/giga-data/giga-voice.db
AUDIO_RECORD_CALLS=1
AUDIO_RECORD_DIR=/home/<WSL-korisnik>/giga-data/recordings
GIGA_CATALOG_REFRESH_MINUTES=60
DASHBOARD_PASSWORD=8730
```

Pravila:

- `DB_PATH` **mora** biti Linux putanja (`/home/...`). Windows putanja se namjerno odbija jer
  `/mnt/c` (9p) strukturno kvari SQLite.
- Provjeri da Notepad nije napravio `.env.txt`:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && ls -la .env* && grep -c '^GEMINI_API_KEY=' .env"
# mora pisati: 1
```

---

## 4. Baza

### A) Prenos postojeće baze (sa starog računara)

1. Na **starom** računaru, u WSL-u, prvo konsoliduj WAL pa kopiraj na Desktop:

```bash
cd ~/giga-data
sqlite3 giga-voice.db "PRAGMA wal_checkpoint(TRUNCATE);"
cp giga-voice.db /mnt/c/Users/<windows-korisnik>/Desktop/
cp -r recordings /mnt/c/Users/<windows-korisnik>/Desktop/ 2>/dev/null
```

2. Na **novom** računaru vrati bazu na Linux disk i provjeri integritet:

```powershell
wsl bash -lc "mkdir -p ~/giga-data && cp /mnt/c/Users/<windows-korisnik>/Desktop/giga-voice.db ~/giga-data/ && ls -la ~/giga-data"
wsl bash -lc "sqlite3 ~/giga-data/giga-voice.db 'PRAGMA integrity_check;'"
```

Rezultat mora biti `ok`. Ako nije — kopiranje nije dobro prošlo, ponovi.

3. Snimke (opcionalno):

```powershell
wsl bash -lc "cp -r /mnt/c/Users/<windows-korisnik>/Desktop/recordings ~/giga-data/ 2>/dev/null; ls ~/giga-data"
```

### B) Nova baza

Pravi se sama pri prvom pokretanju gateway-a. Katalog i pravila puniš u koraku 6.

---

## 5. Zavisnosti i pokretanje

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/gateway && npm install"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent/dashboard && npm install && npm run build"

powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\apply-wsl-config.ps1
wsl --shutdown
# sačekaj 10 sekundi

powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1
```

Očekivani ispis na kraju:

```
Asterisk:  RADI (22.x)
Gateway:   RADI   http://127.0.0.1:4001
Dashboard: RADI   http://127.0.0.1:3007
```

Ako piše `Gateway NE RADI`, vidi dio 9 (greške).

---

## 6. Samo ako je baza nova — napuni je

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/sync-catalog.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/seed-rules.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && DB_PATH=~/giga-data/giga-voice.db node gateway/src/cli/seed-sales-rules.ts"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && DB_PATH=~/giga-data/giga-voice.db node gateway/src/cli/seed-delivery-rule.ts"
```

Očekivano: katalog **3.700+** proizvoda i **14** pravila.

Provjera:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && node --no-warnings -e \"
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('/home/'+require('os').userInfo().username+'/giga-data/giga-voice.db',{readOnly:true});
console.log('proizvoda:', db.prepare('SELECT COUNT(*) c FROM products').get().c);
console.log('pravila:', db.prepare('SELECT COUNT(*) c FROM ai_rules').get().c);
\""
```

---

## 7. Provjere prije prvog poziva (sve moraju proći)

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/verify.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-key.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/test-latency.sh"
```

- `verify.sh` → `radi: 11, ne radi: 0`
- `check-key.sh` → sve četiri ✓ (ključ u `.env`, gateway restartovan, Google prihvata, nema greške)
- `test-latency.sh` → `PRVI GLAS: … ms`, manje od 3000

Zatim telefonski test (korisnik radi):

- MicroSIP: server `127.0.0.1`, port **5160** UDP, korisnik `1001`, lozinka `giga-dev-1001`
- poziv na **600** → AI se mora javiti i govoriti

---

## 7b. Provjera kataloga (obavezna ako AI ne prepoznaje proizvode)

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-catalog.sh"
```

Mora pokazati:

```
proizvoda : 3700+        KVIST : 4        pravila : 14
model     : gemini-2.5-flash-native-audio-latest
echoMode  : false        configured : true
promptVersion : 45
pretraga "kvist" → 4 KVIST TRPEZARIJSKA STOLICA, 70 KM
```

Ako se nešto od ovoga razlikuje, u nastavku je uzrok:

| Rezultat | Uzrok | Rješenje |
|---|---|---|
| `proizvoda: 0` ili < 100 | katalog nije sinhronizovan | `bash scripts/sync-catalog.sh` |
| `proizvoda: 3700+` ali `KVIST: 0` | katalog sa pogrešnog izvora | provjeri `GIGA_BASE_URL` u `.env` |
| `pravila: 0` | pravila nisu ubačena | `seed-rules.sh` + `seed-sales-rules.ts` + `seed-delivery-rule.ts` |
| `model` nije `2.5-flash-native-audio` | stari `.env` | model je zaključan u kodu; restart gateway-a |
| `echoMode: true` | ključ nije pročitan | `bash scripts/check-key.sh` |
| `promptVersion` < 45 | stari prompt | restart gateway-a |
| pretraga „kvist" vraća 0 | baza nema proizvode | sync kataloga |

## 7c. Šta AI mora da zna (ponašanje)

Sve je ugrađeno u kod, ali ovako se mora ponašati u razgovoru:

### Nikada ne izmišljaj kategoriju

Ako kupac kaže nešto što ne postoji u ponudi, **ne smiješ** reći „nemamo medicinska pomagala",
„to je medicinska oprema", „nemamo industrijsku opremu" ni bilo koju kategoriju koju si sam zaključio.

Umjesto toga:

1. uzmi **najbliži naziv iz rezultata** i pitaj: „Mislite li na KVIST TRPEZARIJSKA STOLICA?"
2. ako nijedan nije blizu: „Tog naziva nemamo u ponudi" + pitaj vrstu (stolica, sto, ormar, krevet…)

```
kupac: "imate li kvist"
AI:    "Imamo KVIST trpezarijsku stolicu u bež, tamno sivoj, smeđi ram zelena i khaki — po sedamdeset maraka."

kupac: "imate li onu medicinsku"
AI:    "Tog naziva nemamo u ponudi. Tražite li stolicu, sto, ormar ili nešto drugo?"
```

### „Nemamo" je zabranjeno ako lista nije prazna

Ako alat vrati ijedan artikal — on postoji. Tada se ne kaže „nemamo", ni „nemamo po toj cijeni".

### Boje — uzmi iz `boje_dostupne`

Alat sada vraća **tačan spisak boja za model** (`boje_dostupne` + `varijante_boje` sa cijenom i
stanjem), bez obzira na `limit`. Primjer:

```
"thalia stol" -> boje_dostupne: siv, rozi, bijel, antique, roza, pearl
"kvist"       -> boje_dostupne: smed, zelen, khaki, bez, siv
"repose"      -> boje_dostupne: zelen, smed, siv, bijel, crn
```

Ako kupac pita „koje boje imate" — nabroji **sve** iz `boje_dostupne`. Ne izmišljaj boju koje nema
i ne preskači nijednu.

### Boje samo iz naziva

Reci samo boje koje pišu u nazivima iz rezultata. Ako nema bež — ne reci bež; reci koje boje ima.

### Djelimičan naziv je dovoljan

Kupac ne mora izgovoriti pun naziv: „thal" → THALIA, „kodu"/„codul" → KODU, „repos" → REPOSE,
„ono za spavanje" → krevet, „onaj bijeli sto sa ogledalom" → THALIA … BIJELI.
Ako alat vrati rezultate — nabroji ih. Ako ne vrati ništa, tek onda reci da nema i pitaj vrstu.

### Kako prodaješ jedan model (redom)

1. **Naziv + cijena.**
2. **Sve boje i dimenzije** sa cijenom i stanjem (`varijante_boje`) — svaku posebno, nijednu ne preskoči.
3. **Set**, ako postoji (`kompleti_setovi`) — „Postoji i set: stolica + sto, 180 maraka."
4. **Pitaj za kupovinu:** „Želite li da Vam naručim? Koja boja?"

Fokus je **namještaj** — auto-dijelovi, alati i kablovi nisu ponuda o kojoj se govori.

### Kako prodaješ jedan model (redom)

1. **Naziv + cijena.**
2. **Sve boje i dimenzije** sa cijenom i stanjem (`varijante_boje`) — svaku posebno, nijednu ne preskoči.
3. **Set**, ako postoji (`kompleti_setovi`) — „Postoji i set: stolica + sto, 180 maraka."
4. **Pitaj za kupovinu:** „Želite li da Vam naručim? Koja boja?"

Fokus je **namještaj** — auto-dijelovi, alati i kablovi nisu ponuda o kojoj se govori.

### Ako nisi sigurna 80 % — traži slovo po slovo

Kad alat vrati `sigurnost: niska` (ili ništa nije našao), AI **mora** zamoliti kupca:

> „Možete li mi izgovoriti naziv slovo po slovo?"

Zatim ponovi slova i traži potvrdu: **„Znači, K-E-M-E-T — da li je tako?"**

Server slova sam spaja u riječ i pretražuje (provjereno: „k e m e t" → KEMET POLICA 62x103 i 62x132).
Nikad ne nagađaj kad nisi sigurna — bolje pitati nego fulati.

### Kako razumjeti šta kupac želi

Kupac rijetko govori tačno. Ovako se ponašaš:

| Kupac kaže | Ti radiš |
|---|---|
| samo brend („kodu", „thalia", „repose") | nabroji **sve modele tog brenda** sa cijenama i pitaj koji |
| samo vrstu („stolice", „ormari") | nabroji **2–3 dostupna** modele sa cijenama, pa pitaj detalj |
| opisno („nešto za dnevnu sobu", „za malu sobu") | pitaj **jedno** pitanje: „Tražite li sto, stolicu ili ormar?" |
| boju bez vrste („imate li bijelo?") | pitaj vrstu, pa filtriraj po boji |
| cijenu bez vrste („nešto do sto maraka") | pitaj vrstu, pa filtriraj po cijeni |
| količinu („treba mi pet komada") | zapamti količinu, reci popust (5–9 = 7 %) i nastavi |
| nerazgovijetno („ono, znaš ono") | ponovi šta si razumjela i pitaj jedno pitanje sa dvije opcije |
| pogrešan naziv („codul", „kvíst") | uporedi sa najbližim nazivom i pitaj: „Mislite li na KODU noćni ormarić?" |

**Pravila razumijevanja:**

- **Nikad dva pitanja u istoj rečenici.** Jedno pitanje → odgovor → sljedeće.
- **Provjeri razumijevanje** kad je rečenica nejasna: „Znači, tražite trpezarijsku stolicu za 60 maraka?"
- **Ne ponavljaj pitanje** na koje je kupac već odgovorio (boja, količina, ime).
- **Ne reci „ne razumijem" više od jednom** u pozivu. Drugo pitanje već mora biti konkretno.
- Ako kupac promijeni temu — prati novu temu, ne vraćaj staru.
- Ako kupac ispravi sam sebe („ne, ipak crnu") — prihvati ispravku bez objašnjavanja.
- **Prodaj dalje:** uz artikal predloži dodatak, uz količinu predloži popust.

**Dijalekt i domaće riječi** — prevedi ih sam:

| Kupac kaže | Znači |
|---|---|
| fioka, fioke | ladica |
| ormar, ormarić | ormar (ista vrsta) |
| šank, bife | kuhinjski element / barski sto |
| trosjed, dvosjed, sofa | garnitura |
| kanabe, kaun | krevet |
| stolnjak, ćilim | tepih |
| lampa, luster, sijalica | rasvjeta |

### Ugrađene zaštite (ne podešavaju se)

| Zaštita | Šta radi |
|---|---|
| Izmišljena kategorija | AI dobije ispravku i mora reći naziv iz liste |
| „nemamo" a lista puna | ispravka sa stvarnim nazivima |
| Boja koje nema | ispravka sa stvarnim bojama |
| Naziv van rezultata | ispravka (brend koji alat nije vratio) |
| Lažna narudžba | ispravka ako alat vrati `ok:false` |
| Prazan katalog (<50) | pretraga se odbija, AI kaže da ne može provjeriti |
| Model nedostupan | automatski se koristi prvi tekstualni model koji radi |
| Nerazumljiv govor | AI traži ponavljanje, ne izmišlja |

## 7d. Slabiji računari (HP mini PC i sl.)

Panel sam prepoznaje slab računar i gasi animacije:

- ako je `navigator.hardwareConcurrency <= 4` ili `navigator.deviceMemory <= 4`, ili je u sistemu
  uključeno „smanji animacije" → `<html data-lowpower="1">` (CSS gasi sve animacije, prelaze i sjenke,
  a `motion` radi u `reducedMotion: always` režimu),
- ručno: `http://127.0.0.1:3007/?lowpower=1` (uključi) ili `?lowpower=0` (isključi).

Šta je uklonjeno jer je najviše kočilo:

| Bilo | Sada |
|---|---|
| `filter: blur(8px)` na svakoj promjeni stranice | nema (stranica se odmah prikaže) |
| „zavjesa" (Curtain) pri prvom učitavanju | nema |
| zrno preko cijelog ekrana (`feTurbulence` + `mix-blend-mode`) | nema |
| fiksna mreža preko ekrana sa `mask-image` | nema |
| `backdrop-blur` na sidebaru i panelima | obična prozirna pozadina |
| sjajni `box-shadow` na dugmetu i traci napretka | nema |
| `transition-all` | `transition-colors` (150 ms) |

Ako se na nekom računaru i dalje „vuče", otvori panel sa `?lowpower=1` i javi — dodajemo još.

## 7e. Sinhronizacija kataloga sa giga.ba (i HTTP 429)

Katalog se osvježava automatski (u `.env`: `GIGA_CATALOG_REFRESH_MINUTES=180`, tj. svaka 3 sata) i
ručno:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/sync-catalog.sh"
```

**Novi artikli** se dodaju, a postojeći se ažuriraju (upsert po Shopify ID-u). Ako artikal nestane sa
sajta — nema ga više ni u bazi (sync radi „obriši pa upiši").

### Ako piše `HTTP 429 Too Many Requests`

Shopify je privremeno blokirao IP zbog previše zahtjeva (naš sync + ručna pokretanja).

- kod sam ponavlja zahtjev 6 puta sa sve dužom pauzom (60 s → 5 min) i poštuje `Retry-After`,
- ako i poslije toga padne: **sačekaj 10–15 minuta** i pokreni `sync-catalog.sh` ponovo,
- ne pokreći sync više puta zaredom — svaki pokušaj produžava blokadu,
- provjera: `curl -s -o /dev/null -w "%{http_code}" https://giga.ba/products.json?limit=5&page=1` → mora biti **200**.

**Šta radi while je blokada:** baza ostaje netaknuta (stari katalog), pozivi normalno rade.

## 8. Spremanje i vraćanje tajni

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/secrets-pack.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/secrets-unpack.sh"
```

---

## 9. Greške i rješenja

| Simptom | Uzrok | Rješenje |
|---|---|---|
| `database disk image is malformed` | baza na Windows disku | prebaci u `/home/<korisnik>/giga-data/`, ispravi `DB_PATH`, restart gateway-a |
| `API key not valid` | ključ opozvan ili pogrešno prekopiran | novi ključ u `.env`, restart gateway-a |
| `402 prepayment credits are depleted` | nema kredita na Google nalogu | drugi nalog ili dopuna kredita |
| `Gateway NE RADI` | ključ ili ARI lozinka | `wsl bash -lc "tail -30 /mnt/c/giga-ai-call-agent/.runtime/gateway.log"` |
| MicroSIP se ne registruje | WSL mreža nije mirrored | `scripts/apply-wsl-config.ps1` + `wsl --shutdown` + `start.ps1` |
| AI ne govori, gateway radi | ključ/model | `bash scripts/check-key.sh` |
| AI utihne u sred razgovora | veza ka Gemini-ju | sam se reconnect-uje do 3 puta (log: `ponovno spajam`) |
| AI se ponaša „staro" | stari prompt | restart gateway-a; `promptVersion` mora biti **45** |
| Dashboard prazan | nije buildan | `cd dashboard && npm run build` |
| `npm install` puca | projekat na OneDrive-u | premjesti na `C:\` |
| Katalog 0 proizvoda | nije pokrenut sync | `bash scripts/sync-catalog.sh` |
| Snimke se ne prave | `AUDIO_RECORD_CALLS=0` | postavi `1`; folder se pravi sam |
| Registracija ka 3CX ne prolazi | lozinka/port/mreža | `bash scripts/ast-cli.sh 'pjsip show registrations'`, pa `.runtime/asterisk-console.log` |

Sve odjednom:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/diagnose.sh"
```

---

## 10. Kad stignu podaci za 3CX (Faza 2)

U `.env` upiši:

```
THREECX_HOST=<fqdn centrale>
THREECX_PORT=5060
THREECX_EXT=9001
THREECX_AUTHID=9001
THREECX_PASS=<lozinka>
THREECX_RED=<broj reda>
```

Pa:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/3cx-enable.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/ast-cli.sh 'pjsip show registrations'"
```

Mora pisati `3cx … Registered`. Rollback: `bash scripts/3cx-enable.sh disable`.

Asterisk čita konfiguraciju **direktno iz projekta** (`asterisk/`), pa nema kopiranja u `/etc` i ne
treba `sudo`.

---

## 11. Pravila kojih se držiš

- Portovi: gateway **4001**, dashboard **3007**, SIP **5160** (ne 5060), ARI **8090** (samo localhost).
- Ne diraj portove **3000** i **3002** (drugi programi na računaru).
- Dashboard u produkciji: `npm run serve` (nikad `npm run dev` na Windowsu).
- Nikad ne komituj `.env`, bazu ni snimke.
- Model za govor je `gemini-2.5-flash-native-audio-latest`; drugi modeli se spajaju ali ne daju zvuk
  — zato su blokirani u kodu (`config/index.ts`).
- Windows računar mora biti uključen (Asterisk i gateway rade u WSL-u).
- Poslije restarta računara dovoljna je jedna komanda:
  `powershell -ExecutionPolicy Bypass -File C:\giga-ai-call-agent\scripts\start.ps1`

## 6b. Bolji ASR (Azure / Deepgram) — kako ukljuciti i uporediti

Gemini Live slabo cuje bosanski. Zato sistem moze kao izvor teksta (za transkript i ispravku
razumijevanja) koristiti **Azure Speech** ili **Deepgram**. Razgovor i glas i dalje radi Gemini.

U `.env`:

```
ASR_ENGINE=gemini          # gemini | azure | deepgram
AZURE_SPEECH_KEY=
AZURE_SPEECH_REGION=westeurope
AZURE_SPEECH_LANGUAGE=hr-HR
DEEPGRAM_API_KEY=
DEEPGRAM_LANGUAGE=hr
```

Postupak:

1. Azure: portal.azure.com -> "Speech services" -> Keys and endpoint -> kopiraj KEY 1 i region.
2. Deepgram: console.deepgram.com -> API Keys -> Create (imas besplatni kredit).
3. Upisi kljuceve u `.env`, pa uporedi sva tri motora na istim recenicama:

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && node --no-warnings --env-file-if-exists=.env gateway/src/cli/asr-compare.ts"
```

Skripta cita 6 recenica (ukljucujuci "sobno biciklo" i "KEMET"), pusta ih kroz Gemini, Azure i
Deepgram i ispisuje sta je koji prepoznao + koliko ms mu treba. Na osnovu toga izaberi engine i
upisi `ASR_ENGINE=`.

Cijene: Azure ~1 USD/h razgovora, Deepgram ~0,26 USD/h.

Napomena: ako `ASR_ENGINE` nije gemini, a kljuc fali ili servis padne, automatski se koristi Gemini —
nista se ne kvari.
