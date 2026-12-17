# GIGA AI VOICE — Runbook (Faza 1)

Sve komande se izvršavaju u **WSL2 Ubuntu** terminalu, iz foldera projekta.

Putanja zavisi od toga gdje je projekat: `E:\giga-ai-voice` -> `/mnt/e/giga-ai-voice`,
`C:\giga-ai-voice` -> `/mnt/c/giga-ai-voice`.

```bash
cd /mnt/e/giga-ai-voice     # prilagodi slovu diska
bash scripts/status.sh      # provjeri da si na pravom mjestu
```

---

## 0. Prvi put — šta treba provjeriti

| Šta | Kako provjeriti | Očekivano |
|---|---|---|
| Node 22+ | `node -v` | v22.x ili novije |
| Asterisk 22 | `asterisk -V` | Asterisk 22.x |
| Gateway zavisnosti | `ls gateway/node_modules` | postoji folder |
| Baza + katalog | `bash scripts/status.sh` | broj proizvoda > 0 |

Ako `gateway/node_modules` ne postoji:

```bash
cd gateway && npm install && cd ..
```

---

## 1. Pokretanje stacka (dvije komande)

```bash
# WSL2 — Asterisk + gateway
bash scripts/dev.sh

# Windows — dashboard (drugi terminal)
cd dashboard && npm run dev
```

Dashboard: <http://127.0.0.1:3007> · Gateway API: <http://127.0.0.1:4001/api/status>

Zaustavljanje:

```bash
bash scripts/dev.sh stop      # WSL dio
# dashboard: Ctrl+C u njegovom terminalu
```

---

## 2. Podešavanje softphone-a (Linphone ili Zoiper)

1. Otvori **WSL adresu** na kojoj se vidi SIP server:

   ```bash
   bash scripts/wsl-net.sh
   ```

2. U softphone-u dodaj SIP račun:

   | Polje | Vrijednost |
   |---|---|
   | SIP server / domen | `127.0.0.1` (mirrored režim) ili WSL IP iz koraka 1 |
   | Port | `5160` (UDP) |
   | Korisničko ime | `1001` |
   | Lozinka | `giga-dev-1001` |
   | Lozinka autentikacije | `giga-dev-1001` |
   | Transport | UDP |

   Drugi testni račun: `1002` / `giga-dev-1002`.

3. Provjeri registraciju na dashboardu: **SIP registracija** treba pokazati `1/2` ili `2/2`
   (ili `bash scripts/status.sh`).

### Važno: WSL mreža

* **Preporučeno — mirrored networking** (softphone ide na `127.0.0.1`):

  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\apply-wsl-config.ps1
  wsl --shutdown
  ```

  Zatim ponovo otvori WSL i pokreni stack. Ovo je jedini režim koji radi bez firewall
  pravila, jer sav SIP/RTP saobraćaj ostaje na loopback-u.

* **Bez mirrored (NAT)**: softphone ide na WSL IP (`bash scripts/wsl-net.sh`). WSL IP se
  **mijenja nakon reboot-a** — tada ponovo pokreni skriptu i ispravi račun u softphone-u.
  Ako nema zvuka u jednom smjeru, Windows Firewall blokira dolazni UDP na `vEthernet (WSL)`.

---

## 3. Pozivi

| Ekstenzija | Šta radi |
|---|---|
| **600** | AI sekretarica (ulaz u Stasis aplikaciju `giga-voice`) |
| 601 | Asterisk echo test — provjera SIP/RTP-a bez AI-a |
| 602 | Reprodukcija testnog audio fajla |
| 1001 / 1002 | Direktan poziv između dva softphone-a |

---|---

Testni izlazni poziv (bez ručnog biranja): na dashboardu **Live Voice Test → Pozovi AI**
(Asterisk zove `PJSIP/1001` i spaja na AI).

---

## 4. Gemini ključ (ono što treba dostaviti)

1. Napravi API ključ: <https://aistudio.google.com/apikey>
2. Upiši u `.env` (u rootu projekta):

   ```bash
   GEMINI_API_KEY=ovdje_tvoj_kljuc
   GEMINI_LIVE_MODEL=gemini-live-2.5-flash-preview
   GEMINI_VOICE=Aoede
   ```

3. Restartuj gateway: `bash scripts/gateway-start.sh stop && bash scripts/gateway-start.sh`
4. Na dashboardu provjeri **Test Gemini konekcije**. Ako javi grešku o modelu, provjeri
   aktuelni naziv modela u zvaničnoj dokumentaciji (<https://ai.google.dev/gemini-api/docs/live>)
   i upiši ga u `GEMINI_LIVE_MODEL` (ili u dashboardu → AI konfiguracija → Gemini model).

Bez ključa sistem radi u **ECHO režimu**: poziv se uspostavlja, zvuk se vraća nazad, ali AI
ne razgovara. Dashboard to uvijek pokazuje tačno (nikad lažno "connected").

---

## 5. Provjere i dijagnostika

```bash
bash scripts/status.sh              # stanje svega
bash scripts/selftest-media.sh      # audio put kroz Asterisk (bez softphone-a)
bash scripts/selftest-call.sh       # cijeli pozivni tok kroz gateway
bash scripts/selftest-tools.sh      # šta AI stvarno odgovara (pretraga, dostava, reklamacije)
bash scripts/sync-catalog.sh        # ručno osvježavanje javnog kataloga

tail -f .runtime/gateway.log        # log gateway-a
tail -f .runtime/asterisk-console.log   # log Asterisk-a
bash scripts/ast-cli.sh "pjsip show endpoints"   # SIP registracije
bash scripts/ast-cli.sh "core show channels"     # aktivni kanali
bash scripts/ast-cli.sh "bridge show all"        # bridge-ovi
```

### Česti problemi

### Kako se čita selftest-tools

Pokazuje tačno šta model dobija kao odgovor alata: da "bela komoda" nađe proizvode, da
nepostojeći proizvod vrati `pronadeno: 0` (da model ne izmišlja), da dostava/reklamacije
imaju izvor i datum, i da se zahtjev za zaposlenika evidentira. Ako ovdje nešto padne, AI bi
u razgovoru lagao ili šutio — ne pokretati pozive dok je crveno.

| Simptom | Uzrok / rješenje |
|---|---|
| Dashboard: „Gateway offline“ | Gateway nije pokrenut: `bash scripts/gateway-start.sh`. Provjeri `tail -30 .runtime/gateway.log`. |
| Softphone se ne registruje | Pogrešan host/port. `bash scripts/wsl-net.sh`; port je **5160**, ne 5060. Provjeri da je Asterisk pokrenut. |
| Softphone: „incorrect password“ | Telefon šalje registraciju na **5060**, gdje odgovara *sistemski* Asterisk i vraća 401. Upiši port u SIP server: `172.30.71.173:5160`. |
| Softphone: „Request Timeout“ | Asterisk prima paket ali ne odgovara. Provjeri da `pjsip.conf` nema nevažeću opciju (Asterisk tada ne može napraviti transport): `grep -a "Could not create an object of type 'transport'" .runtime/asterisk-console.log`. Test: `python3` probe ili `bash scripts/ast-cli.sh "pjsip show transports"`. Ako je transport sumnjiv, `bash scripts/ast-start.sh stop && bash scripts/ast-start.sh`. |
| Registracija radi, poziv na 600 se prekida | Stasis aplikacija nije registrovana → gateway ne radi. Pozovi 601/602: ako oni rade, SIP je OK a problem je gateway. |
| Nema zvuka iz AI-a | Provjeri `audioPath` u dashboardu (mora biti „uspostavljen“). Ako stoji „čekam RTP“, Asterisk ne šalje audio — pozivaoc (softphone) mora poslati barem tišinu; provjeri firewall ako je NAT režim. |
| AI govori, ali se ne čuje prekid | `GEMINI_ENABLE_*` i barge-in rade preko `interrupted` događaja; ako je prekid spor, smanji `AUDIO_CHUNK_MS` (npr. 10) — latencija odlaznog buffera je ≤ 3 s po dizajnu. |
| „Stasis initialization failed“ pri startu | `astdbdir` mora biti pisiv; skripta to rješava — pokreni kroz `bash scripts/ast-start.sh`, ne ručno. |
| Port 5060 zauzet | Sistemski Asterisk servis. Naš Asterisk koristi 5160/8090 i ne dira ga. |
| Dashboard na 3000 je zauzet | Na ovoj mašini 3000/3002 koriste drugi projekti; naš dashboard je na **3007** (`dashboard/package.json`). |

---

## 6. Gdje se šta nalazi

| Put | Sadržaj |
|---|---|
| `.env` | sve tajne i podešavanja (nikad u git) |
| `asterisk/*.conf` | SIP/dialplan/ARI konfiguracija (projektna, ne dira `/etc`) |
| `.runtime/asterisk.conf` | generisana konfiguracija (putanje za ovaj računar) |
| `.runtime/gateway.log`, `.runtime/asterisk-console.log` | logovi |
| `data/giga-voice.db` | SQLite: pozivi, transkripti, postavke, katalog |
| `data/knowledge.json` | provjereni javni tekstovi (dostava, reklamacije, kontakt) sa izvorom |
| `gateway/src/**` | gateway (Node 22, TypeScript bez build koraka) |
| `dashboard/src/**` | Next.js dashboard |

## Dashboard se sam osvježava (riješeno 16.12.2026)

**Simptom:** stranica se stalno reloaduje, ništa se ne može kliknuti.

**Uzrok:** dashboard je radio u razvojnom režimu (`next dev`). Na Windows disku (E:)
Turbopack u krug primijeti "promjenu" i rekompajlira, a svaki rekompil pokrene
Fast Refresh u browseru — izgleda kao beskonačno osvježavanje.

**Rješenje:** pokretati **produkcijski** server:

```bash
cd dashboard
npm run build     # jednom, ili kad se kod mijenja
npm run serve     # next start -p 3007  (bez watch-a, bez reload-a)
```

`scripts/start.ps1` sada sam pokreće `npm run serve` ako dashboard ne radi.
Razvojni režim (`npm run dev`) koristiti samo dok se aktivno mijenja kod.
