# GIGA AI VOICE — Arhitektura Faze 1

Verzija: 1.0 · Faza: lokalni SIP Voice AI prototip · Kompanija: Giga.ba

---

## 1. Cilj faze 1

Softphone (Linphone/Zoiper) → **stvarni SIP poziv** → lokalni Asterisk → **AI razgovor u
realnom vremenu na bosanskom** (Gemini Live) → glasovni odgovor → transkript u dashboardu.

Nema pozivanja na 3CX, BH Telecom, GigaHub, interne baze, niti stvarne kupce. Sve je
izolovano na lokalnom računaru (E:\giga-ai-voice).

---

## 2. Komponente i tok podataka

```
┌──────────────────┐  SIP/UDP 5160 + RTP 12000-12199
│ Linphone/Zoiper  │────────────────────────────────────┐
│ (Windows)        │                                    │
└──────────────────┘                                    ▼
                                        ┌────────────────────────────────┐
                                        │ Asterisk 22 (WSL2 Ubuntu 26.04)│
                                        │  res_pjsip + chan_pjsip        │
                                        │  app_stasis  (app "giga-voice")│
                                        │  res_ari_channels (ARI HTTP/WS)│
                                        │  res_rtp_asterisk              │
                                        └───────┬──────────────┬─────────┘
                                     ARI (HTTP+WS)           │ externalMedia
                                     127.0.0.1:8090          │ (RTP, slin 8 kHz)
                                                ▼            ▼
                                   ┌─────────────────────────────────────┐
                                   │ GIGA AI VOICE GATEWAY (Node.js 22)  │
                                   │  ari/       ARI klijent + event bus │
                                   │  audio/     RTP, resampler, buffer  │
                                   │  gemini/    Live sesija + tools     │
                                   │  calls/     CallSession, prekid,    │
                                   │             transkripti             │
                                   │  products/  javni giga.ba katalog   │
                                   │  store/     SQLite (node:sqlite)    │
                                   │  http/      REST + WebSocket za UI  │
                                   └───────┬──────────────────┬──────────┘
                                           │ WSS              │ REST/WS :4001
                                           ▼                  ▼
                              ┌────────────────────┐  ┌─────────────────────┐
                              │ Gemini Live API    │  │ Next.js dashboard   │
                              │ (Google, HTTPS)    │  │ (Windows :3000)     │
                              └────────────────────┘  └─────────────────────┘
```

---

## 3. Zašto ARI + externalMedia (a ne nešto drugo)

**SIP i Gemini WebSocket ne mogu direktno razgovarati.** Asterisk ne zna šta je Gemini,
Gemini ne zna šta je SIP/RTP. Potrebna je gateway komponenta koja radi tri stvari:
kontroliše poziv (answer, bridge, hangup), prima/šalje **sirovi audio** i prevodi format.
Asterisk 22 nudi tačno taj mehanizam:

| Opcija | Ocjena | Razlog |
|---|---|---|
| **ARI Stasis + `externalMedia` (odabrano)** | ✅ | Zvanično podržano; Asterisk nam daje **dekodirani PCM** (`slin`, 8 kHz/16-bit), pa gateway ne mora dekodirati G.711, voditi jitter buffer ni DTMF. Kontrola poziva ide preko ARI REST/WS. |
| AudioSocket (`chan_audiosocket`) | ⚠️ | Radi, ali je 8 kHz slin u custom TCP protokolu, bez kontrole poziva; sve per-call stanje moramo sami. Manje fleksibilno za kasnije (transfer, snimanje, hold). |
| `EAGI`/`Dialplan + fork audio` | ❌ | Zaglavljuje thread dijalplana, loše za prekidanje i više paralelnih poziva. |
| SIP direktno u Node (`sip.js`, `drachtio`, `rtpengine`) | ❌ | Dupliramo SIP stack i RTP; gubimo Asterisk kao kasniji most prema 3CX/BH Telecom. |
| Dvije noge (Linphone→Gemini preko browsera) | ❌ | To je "web simulacija", korisnik je eksplicitno odbio. |

`externalMedia` kanal se ponaša kao još jedan učesnik u bridge-u: Asterisk šalje RTP na
naš UDP port i primа RTP od nas. Naš gateway je time ravnopravan sagovornik u pozivu.

**Kontinuitet prema Fazi 2 (3CX):** 3CX se povezuje na Asterisk kao SIP trunk. AI ekstenzija
ostaje ista Stasis aplikacija, pa gateway i Gemini sloj se **ne mijenjaju** — mijenja se samo
`pjsip.conf` (novi trunk) i način transfera. Zato je ARI izbor koji neće trebati prepravljati.

---

## 4. Kako Linphone/Zoiper komunicira s Asteriskom

1. Asterisk sluša **PJSIP na UDP 5160** (`asterisk/pjsip.conf`), bind `0.0.0.0`.
2. Softphone se registruje sa ekstenzijom **1001** ili **1002** (lokalni dev kredencijali).
3. Poziv na **600** ulazi u kontekst `local-phones` → `Stasis(giga-voice,GIGA)`.
   Asterisk time predaje kontrolu gateway-u i **čeka** da gateway odgovori na kanal.
4. Gateway preko ARI: `POST /channels/{id}/answer` → kreira bridge (mixing) → kreira
   `externalMedia` kanal → dodaje oba kanala u bridge → audio teče u oba smjera.
5. Kodek: PJSIP endpointi nude `ulaw,alaw` (G.711, 8 kHz). Asterisk transcodira u `slin`
   za externalMedia (to je razlog zašto je `format=slin` u ARI pozivu — nema transkodiranja
   u Node-u, samo resampling).

Zato je i **RTP port opseg** 12000–12199 (u `rtp.conf`) manji od defaultnog; za lokalni
prototip je dovoljan i lakše se prati.

### WSL2 mreža (bitno za Windows + Linphone)

Asterisk radi u WSL2, softphone na Windowsu. Dvije varijante:

* **Mirrored networking (preporučeno)** — `networkingMode=mirrored` u `C:\Users\<user>\.wslconfig`:
  `127.0.0.1` je zajednički za Windows i WSL, pa softphone ide na `127.0.0.1:5160` i sav
  RTP ide preko loopback-a (Windows Firewall ne filtrira loopback). Ovo je jedina varijanta
  koja radi bez ijednog firewall pravila. Postavlja se skriptom `scripts/apply-wsl-config.ps1`.
* **NAT (default)** — softphone ide na **WSL IP** (`scripts/wsl-net.sh` ga ispiše).
  RTP tada prelazi Windows Firewall prema `vEthernet (WSL)`; obično prolazi, ali ako ne,
  potreban je jedan inbound UDP pravac. WSL IP se mijenja nakon reboot-a.

Gateway se zato **ne veže na `127.0.0.1` nego na `0.0.0.0`** (i ARI na `0.0.0.0`), a
`external_host` se izračunava iz `ARI_EXTERNAL_HOST` (default `127.0.0.1`) — tako obje
varijante rade bez izmjene koda.

---

## 5. RTP → Gemini Live: tačan put audio uzorka

```
Linphone ─ G.711 8 kHz ─► Asterisk (chan_pjsip) ─ transcode ─► slin 8 kHz 16-bit mono
        ─ externalMedia RTP (20 ms = 160 samples = 320 B) ─► gateway UDP

gateway: depacketize RTP → PCM16 8 kHz
       → resample ×2 → PCM16 16 kHz
       → base64 → session.sendRealtimeInput({ audio: { data, mimeType:"audio/pcm;rate=16000" } })
       → Gemini Live

Gemini Live ─ PCM16 24 kHz (modelTurn.parts[].inlineData.data, base64)
       → resample ÷3 (low-pass + decimate) → PCM16 8 kHz
       → RTP payload type 0 (PCMU) ili... ✗ ne: saljemo slin, pa je payload "L16/8000"
       → 320 B po paketu, seq/timestamp rastu po 160 ─► Asterisk externalMedia
```

Ključne odluke:

* **Resampling u gateway-u, ne u Asterisku.** Asterisk bi mogao `slin16`, ali 3:1 decimacija
  24k→8k i dalje mora negdje; držimo audio matematiku na jednom mjestu i u integer-omjerima
  (×2 i ÷3), bez egzotičnih stopa i bez `ffmpeg` procesa po pozivu.
* **8 kHz mono slin** je najmanji zajednički imenilac: G.711 je 8 kHz, telefonski govor je
  ≤4 kHz, a Gemini 16 kHz ulaz je ionako "više nego dovoljno" za telefon.
* **20 ms paketi** (standard za telefonski audio) — dovoljno mali za latenciju, dovoljno
  veliki da ne gušimo event loop (50 paketa/s po smjeru).

---

## 6. Tehnički izazovi i kako su riješeni

| # | Izazov | Rješenje u kodu |
|---|---|---|
| 1 | **Kodeci / format** | Asterisk transcodira G.711→`slin`; gateway radi samo PCM16. Nema dekodera u Node-u. |
| 2 | **Format mismatch 8k vs 16k vs 24k** | `audio/resampler.ts`: ×2 linearna interpolacija (8k→16k), ÷3 low-pass decimacija (24k→8k). |
| 3 | **Latencija** | 20 ms RTP paketi, bez dodatnog "batch"-ovanja prema Geminiju, jedan `setInterval` po pozivu (bez `setTimeout` lavine), bridge se gradi prije odgovora na poziv. |
| 4 | **Prekidanje (barge-in)** | Gemini emituje `serverContent.interrupted`; gateway odmah (a) prazni queue odlaznog audia, (b) šalje `PAUSE`-ekvivalent (nema više buffera), (c) Asterisk nastavlja slati korisnikov audio koji Gemini već ignoriše. Nema "govori preko korisnika" efekta jer je odlazni buffer ≤100 ms. |
| 5 | **Jitter / WSL mreža** | RTP dolazi preko loopback-a; držimo mali reorder buffer (2 paketa). Ako je `networkingMode=mirrored`, jitter praktično nema. |
| 6 | **Prazan audio prema Asterisku** | Ako Gemini ne šalje audio, šaljemo tišinu (µ-law `0xFF`) istom brzinom, da timestamp/sekvenca ostanu monotoni.
| 6b | **Adresa Asteriskovog RTP porta nije poznata unaprijed** | `externalMedia` nam ne kaže svoj RTP port; koristimo **simetrični RTP**: adresu naučimo iz prvog paketa koji Asterisk pošalje, a odlazni audio (pozdrav) držimo u redu do ~2 s dok se to ne desi — u praksi 20–60 ms, jer softphone odmah šalje tišinu. Ako RTP ne dođe, dashboard pokazuje `audioPath: waiting` (nikad lažno „ok“). |
| 6c | **Payload type za linearni audio** | `slin` preko RTP-a nema statički payload type i Asterisk je odbijao naše pakete. Zato je kodek **G.711 µ-law (PCMU, PT 0)** — provjereno kroz Asterisk u oba smjera; kvalitet je ionako telefonski (≤4 kHz). |
| 7 | **Asterisk ARI "channel gone"** | Svaki `ChannelDestroyed`/`StasisEnd` gasi sesiju i Gemini WS; nema "zombi" sesija koje troše kvotu. |
| 8 | **Model / API se mijenja** | Naziv modela, glas i jezik su **env varijable** (`GEMINI_LIVE_MODEL`), a gateway na nepoznat model vraća čitljivu grešku u dashboard, ne puca. Pozivi SDK-a su provjereni protiv instalirane verzije `@google/genai` 1.52.0 (`LiveConnectParameters{model,callbacks,config}`, `sendRealtimeInput({audio:{data,mimeType}})`, `LiveServerContent{modelTurn,interrupted,turnComplete,inputTranscription,outputTranscription}`, `FunctionResponse{id,name,response}`) — vidi `gateway/src/gemini/live.ts`. |
| 9 | **Bez API ključa** | `GATEWAY_ECHO_MODE=1` — poziv radi, Asterisk vrati audio (provjera SIP/RTP puta). Dashboard jasno prikazuje "Gemini: nije konfigurisan", nikad lažno "connected". |
| 10 | **Halucinacije o proizvodima** | Alat `search_products`/`get_product` vraća **samo** redove iz lokalnog kataloga sinhronizovanog sa javnog `giga.ba/products.json`, sa `source_url` i `fetched_at`. Prompt zabranjuje izmišljanje cijena. |

---

## 7. Struktura foldera

```
E:\giga-ai-voice\
├── .env.example              # sve varijable, bez tajni
├── asterisk/                 # ASTERISK KONFIGURACIJA (vlasništvo projekta, ne dira /etc)
│   ├── asterisk.conf         # astrundir/log dir → .runtime/
│   ├── modules.conf          # samo potrebni moduli
│   ├── pjsip.conf            # transport 5160, ekstenzije 1001/1002
│   ├── extensions.conf       # 600 → Stasis(giga-voice)
│   ├── ari.conf              # ARI korisnik
│   ├── http.conf             # ARI na 8090
│   ├── rtp.conf              # RTP 12000-12199
│   └── logger.conf
├── gateway/                  # Node.js AI Voice Gateway (bez build koraka)
│   └── src/
│       ├── index.ts          # bootstrap
│       ├── config/           # env validacija (zod-free, ručna)
│       ├── ari/              # ARI REST klijent + WS event loop
│       ├── audio/            # rtp, resampler, pcm utils, tone generator
│       ├── gemini/           # live sesija, system prompt, tools
│       ├── calls/            # CallSession, CallManager, transkript
│       ├── products/         # giga.ba javni katalog (sync + search)
│       ├── store/            # SQLite repozitorij (calls, transcripts, config)
│       ├── http/             # REST + WS za dashboard
│       └── util/             # logger, env, ids
├── dashboard/                # Next.js 15 + React + TS + Tailwind
├── scripts/                  # start/stop/test skripte (bash + ps1)
├── data/                     # SQLite baza, sirovi katalog JSON
├── .runtime/                 # logovi, asterisk socket, PID fajlovi (git-ignored)
└── docs/                     # ARCHITECTURE, RUNBOOK, ROADMAP, GEMINI-VOICE
```

---

## 8. Plan implementacije (redom kojim je izveden)

1. **Asterisk konfiguracija** bez diranja `/etc/asterisk` (projektni `-C`), portovi 5160/8090.
2. **ARI klijent + event loop** → Stasis aplikacija prima poziv.
3. **Audio transport**: externalMedia, RTP depacketizer/packetizer, resampler.
4. **Echo test** (bez Geminija) → dokaz da SIP/RTP put radi.
5. **Gemini Live** sesija: system prompt, glas, transkripti, prekidanje.
6. **Javni katalog giga.ba** (Shopify JSON) → SQLite FTS5 + tool calling.
7. **REST/WS API** za dashboard + perzistencija poziva.
8. **Dashboard** (5 sekcija iz specifikacije), stvarno povezan na API.
9. **Provjere**: health endpoint, SIP registracija, testni poziv, transkript u bazi.

---

## 9. Šta je predviđeno za kasnije faze (samo planirano)

| Faza | Šta se dodaje | Zašto arhitektura već podržava |
|---|---|---|
| 2 — 3CX | 3CX trunk → Asterisk, AI na vlastitoj ekstenziji, transfer | Dijalplan/trunk je izolovan u `pjsip.conf`; AI je zaseban Stasis app. Transfer = ARI `channels/{id}/redirect` ili `bridges` + `originate`. |
| 3 — BI | Baza znanja, dostava, reklamacije, poslovni alati | `products/` modul → proširuje se na `knowledge/`; Gemini `tools` se dodaju deklaracijom, bez promjene audio sloja. |
| 4 — Produkcija | Server, monitoring, više paralelnih poziva, kontrola troškova | `CallManager` je per-call izolovan; `store/` je repozitorij (SQLite → Postgres/Firebase bez promjene pozivalaca); metrike po pozivu (trajanje, trajanje Geminija, broj tool poziva). |

**Firebase u Fazi 1: nije potreban.** Razlog: sve je na jednom računaru, potreban je
perzistentan zapis poziva/transkripata i konfiguracije — SQLite to radi bez mreže, bez
kredencijala i bez rizika da lokalni prototip dira bilo šta u cloudu. Sve pristupa bazi kroz
`store/` repozitorij, pa je prelazak na Firebase kasnije izmjena jednog modula.

### Firebase Realtime Database (uključen 16.12.2026)

Projekat `giga-ai-voice`, RTDB region `europe-west1`, baza
`https://giga-ai-voice-default-rtdb.europe-west1.firebasedatabase.app`.

**SQLite ostaje glavni izvor za AI pretragu** (FTS5 + fuzzy na bosanskom). RTDB je **kopija**
za panel/aplikacije i ne može srušiti poziv ako padne mreža.

```
SQLite (3.706 proizvoda, sve)
   │  catalogFilter.classifyProduct()
   ▼
Samo namještaj i kućne potrepštine (1.418)
   │  gateway/src/firebase/rtdb.ts  (REST, batch 150)
   ▼
RTDB:  /products/{kljuc}   naziv, cijena, kategorija, brend, dostupno,
                           link, slika, opis, izvor, azurirano
       /meta/catalog       count, source, syncedAt, filter, excluded
       /settings           ime, firma, pozdrav, glas, model, jezik
       /live/{callId}      (rezervisano za Fazu 2)
       /health/gateway     ok, ts
```

**Filter (`gateway/src/products/catalogFilter.ts`)** — vlasničko pravilo: u bazu idu
**samo namještaj i kućne potrepštine**. Redoslijed provjere:

1. jaka oznaka tehnike/auto dijela (`auto`, `ssd`, `hdd`, `kabal`, `adapter`, `monitor`,
   `blender`, `spojler`, `gepek`, `toyota`, `usb`, `tastatura`, `mobitel`, `printer`, `toner`,
   `router`, `sijalica za auto` …) → **odbaci**, čak i ako naziv sadrži „komoda“
2. kategorija sa liste namještaja → prihvati
3. naziv sadrži riječ namještaja (komoda, polica, stolica, ormar, krevet, luster, tepih …) → prihvati
4. sve ostalo → **odbaci** (bolje propustiti nego ubaciti tehniku)

Rezultat: 3.706 → **1.418** proizvoda (odbaceno 2.283: blende, spojleri, kablovi, diskovi,
računari, telefoni, kamere, printeri, rasvjeta za auto).

**Lokalna baza i dalje ima sve 3.706 proizvoda** — AI može odgovoriti i na pitanje o kablu.
Filter važi samo za ono što se šalje u Firebase.

**Sigurnosna pravila RTDB** (Firebase konzola → Realtime Database → Rules). Trenutno su u
test režimu (otvoreno pisanje), pa ih treba zatvoriti:

```json
{
  "rules": {
    ".read": true,
    ".write": false,
    "health": { ".write": true }
  }
}
```

Kada se pravila zatvore, gateway piše preko `FIREBASE_DB_SECRET` (ili Admin SDK-a sa
service account JSON-om) — do tada upis radi jer su pravila otvorena.

**Komande:**

```bash
bash scripts/firebase-sync.sh                    # CLI sync
curl -X POST localhost:4001/api/firebase/sync    # preko gatewaya
```

### Pravila administratora za AI (16.12.2026)

Administrator u dashboardu (stranica **Pravila za AI**, `/rules`) piše samo **naziv** i
**šta asistentica kaže**. Ključne riječi NE piše čovjek — generiše ih AI (`gemini/ruleTriggers.ts`,
model `gemini-3.5-flash-lite`) i služe samo kao podsjetnik usred poziva. Asistentica ionako
razumije smisao; provjereno da pravilo primijeni i bez ijedne ključne riječi:

> „Ako bih htio da vidim komodu prije nego što je kupim, kako to ide?"
> → „Poštovani, Giga.ba nema fizički salon… prodaja ide preko web shopa uz dostavu." 

```
Tabela ai_rules (SQLite)
  title, triggers, answer, priority, enabled, created_at, updated_at
        │
        ├── buildRulesBlock()  → dio sistemskog prompta na početku poziva (sva uključena)
        └── matchRules()       → na svaku izgovorenu rečenicu kupca
                                 ako se okidač pojavi → sendContext() sa podsjetnikom
                                 (turnComplete: false — model ne počinje novi odgovor)
```

Ključne odluke:

* **Pravilo ne može izmisliti cijenu.** Za cijene i stanje važi alat nad katalogom; pravilo
  određuje način odgovora i činjenice koje alat ne pokriva (npr. „nemamo salon“).
* **Pismo → govor.** Ako je pravilo napisano kao poruka („Poštovani… Srdačan pozdrav“),
  model izostavlja pozdrav i potpis, a zadržava sadržaj. Provjereno na živom modelu.
* **Bez dijakritike pri poređenju** — „uživo“ = „uzivo“, „doći“ = „doci“.
* Prazna lista okidača = pravilo važi uvijek (i dalje ga model primjenjuje po smislu).
* Novi model za tekst: `gemini-2.5-flash` više nije dostupan novim ključevima (404);
  koristi se `gemini-3.5-flash-lite`, promjenjivo preko `GEMINI_TEXT_MODEL`.
* Podsjetnik se šalje **najviše jednom po pravilu u pozivu** (`appliedRuleIds`), da model
  ne bi ponavljao istu rečenicu.
* Izmjene važe od sljedećeg poziva (postavke se čitaju na početku razgovora).

REST: `GET/POST /api/rules`, `PUT/DELETE /api/rules/:id`, `POST /api/rules/test`.

### Naručivanje preko telefona (16.12.2026)

Kupac može naručiti u pozivu. Tok je strog i propisan pravilom #11
(„Primanje narudžbe telefonom", važi uvijek):

```
1) AI pita: IME            -> kupac kaže: "Amir"
2) AI pita: PREZIME        -> "Hodžić"          (zapisuje se TAČNO, sa ž i ć)
3) AI pita: BROJ TELEFONA  -> "061 123 456"
4) AI ponovi cifru po cifru -> "nula šest jedan, jedan dva tri, četiri pet šest. Je li tačno?"
5) kupac potvrdi           -> alat zapisi_narudzbu
6) AI ponovi narudžbu i kaže da će ga kontaktirati radi potvrde
```

Nikad ne pita dva podatka u istoj rečenici. Ako nije siguran, pita „Možete li ponoviti?".
Ako kupac sam kaže sve odjednom — prihvati, ali ipak ponovi radi provjere.

**Alat `zapisi_narudzbu`** (`gemini/tools.ts`) provjerava prije upisa:

* ime ≥ 2 znaka, prezime ≥ 2 znaka, telefon ≥ 6 cifara, bar jedan proizvod
* ako nešto nedostaje → vraća `ok: false` i tačno koje polje, uz uputu da pita po redu
* ako proizvod nema cijenu → dopunjava je iz kataloga
* ako naručeni proizvod nije na stanju → vraća `upozorenje_nedostupno` i model to kaže kupcu

**Tabela `orders`** (SQLite): `ime, prezime, telefon, proizvodi (JSON), napomena, status, call_id`.
Statusi: `novo` → `obradeno` / `otkazano`.

**Dashboard** — stranica **Narudžbe** (`/orders`, tab pored „Baza proizvoda"):

* lista narudžbi sa imenom, telefonom (klik = poziv), proizvodima, cijenom i napomenom
* dugmad: *Označi obrađeno*, *Otkaži*, *Obriši*
* link na transkript poziva iz kojeg je narudžba nastala
* brojači: ukupno / novih / obrađenih

REST: `GET /api/orders`, `GET /api/orders/:id`, `PUT /api/orders/:id/status`, `DELETE /api/orders/:id`.

**Test:** `bash scripts/test-order.sh` vodi cijeli razgovor (5 replika) i na kraju provjerava
da su ime, prezime (sa dijakritikom), telefon i proizvod tačno zapisani.

#### Naša slova (č/ć/š/ž/đ) — pravilo bez izuzetka

**`c` ostaje `c`, `č` ostaje `č`.** Nigdje se ne vrši zamjena, „normalizacija“ ni
pojednostavljivanje teksta. Provjeren put:

```
dashboard (textarea, charset=utf-8)
   -> POST /api/rules  (JSON, charset=utf-8)
   -> SQLite ai_rules  (TEXT, UTF-8)
   -> buildRulesBlock()  -> sistemski prompt za Gemini
   -> model izgovara tačno te riječi
```

Mjesta gdje se dijakritika **namjerno** ignoriše (samo za poređenje, nikad za prikaz):

* `matchRules()` i `fuzzySearch()` — poređenje izgovorenog sa okidačima/nazivima
  („uživo“ = „uzivo“), jer prepoznavanje govora ne vraća uvijek kvačice.
* FTS pretraga kataloga — `stripDiacritics()` samo u upitu, rezultati se prikazuju tačno.

**Zaštita:** ako tekst sadrži `U+FFFD` (znak koji nastaje kad se naša slova pokvare
pogrešnim kodiranjem), API **odbija** zahtjev sa 400 i porukom da se pravilo upiše u
dashboardu. Bolje odbiti nego pustiti AI-ju da izgovara pokvarene riječi.

**Pravilo za rad:** tekst sa našim slovima (pravila, pozdravi, baza znanja) upisuje se
**samo kroz dashboard**. Windows `CMD`/`PowerShell` i `curl` iz Git Basha mijenjaju
kodnu stranicu i kvare č/ć/š/ž/đ.

**Provjera (7 testova, exit code 1 ako ijedan znak se promijeni):**

```bash
bash scripts/test-encoding.sh
```

Pokriva: mala i velika slova, na početku i unutar riječi, `„navodnici“`, duga crtica `—`,
te da prompt za AI sadrži tačno te znakove.
Početna pravila: `bash scripts/seed-rules.sh` (idempotentno, osvježava po nazivu).

---

### Brzina odgovora i kvalitet zvuka (16.12.2026)

Mjereno na pravom pozivu kroz Asterisk (`bash scripts/test-latency.sh`) i na stvarnom
glasu modela (`bash scripts/test-audio-quality.sh`).

**1. Model — glavni krivac za čekanje**

| Model | Prvi glas od javljanja |
|---|---|
| `gemini-2.5-flash-native-audio-latest` (prije) | 1588–2215 ms |
| `gemini-3.1-flash-live-preview` (sada) | 904–1303 ms |

Uz to: `thinkingBudget: 0` (model ne „razmišlja" prije govora) i detekcija govora
`silenceDurationMs: 300` (prije je čekao znatno duže tišine prije nego odgovori).
Podešavanja: `GEMINI_LIVE_MODEL`, `GEMINI_VAD_SILENCE_MS`, `GEMINI_VAD_PREFIX_MS`,
`GEMINI_THINKING_BUDGET`.

**2. Konverzija 24 kHz → 8 kHz — krivac za „gutanje" slova**

Gemini govori do 12 kHz, telefon prenosi do 3.4 kHz. Stari kod je uzimao prosjek 3 uzorka
(bez pravog filtra) pa se sve iznad 4 kHz preslikavalo nazad u govorni opseg (aliasing):
glas zvuči šušteće i nejasno, slogovi se „gube".

Mjereno na stvarnom glasu modela:

| | Staro (prosjek 3) | Novo (FIR 48 tapova) |
|---|---|---|
| Govorni opseg 0.3–3.4 kHz | 0.00158 | 0.00158 (nepromijenjen) |
| Šum 3.4–4.0 kHz | 0.00035 | 0.00006 (**−81.6%**) |
| Jačina (RMS) | 0.13328 | 0.13425 |

**3. Tempiranje izlaza** — `setInterval` na Windows/WSL „plesa", pa audio ide u rafalima.
Sada: `setTimeout` sa apsolutnim vremenom i nadoknadom do 3 frame-a (60 ms) — ravnomjeran tok.
Backlog se reže po cijelim 20 ms frame-ovima (prije je mogao presjeći riječ na pola).

**4. Dijagnostika eha** — ako zvuk iz zvučnika uđe u mikrofon, model sam sebe prekida
(zvuči kao da preskače riječi). Na kraju poziva u log ide upozorenje sa trajanjem eha.
Rješenje: slušalice ili `AUDIO_HALF_DUPLEX=1` (dok AI govori ne sluša mikrofon; gubi se
mogućnost prekidanja).

**Naredbe za provjeru:**

```bash
bash scripts/test-latency.sh          # ms od javljanja do prvog glasa
bash scripts/test-audio-quality.sh    # šum/aliasing u 24k->8k konverziji
```

**5. Prekidi pri čitanju kataloga (16.12.2026, riješeno)**

Simptom: AI počne da čita nazive/cijene i u sredini **nestane dio govora**.

Uzrok: `trimQueue()` je rezao odlazni audio na 4 s reda čekanja. Model pri čitanju
kataloga generiše zvuk brže od realnog vremena (red naraste i do 5-6 s), pa je svaki
prelaz preko 4 s **odbacivao početak govora**. U jednom pozivu zabilježeno 12 odbacivanja.

Popravke:

* red se više ne reže na 4 s — čuva se do 25 s (telefon svakako ne prima = poziv propao)
* nadoknada nakon zastoja procesa (Windows/WSL zna zastati 300-600 ms): do 8 frame-ova
  (160 ms) po tiku, umjesto preskakanja vremena
* u log poziva ide `najveći red X s` i broj kasnih tikova — da se vidi da li model bježi

Mjereno poslije popravke: `652 tika, kasnih 2 (0%), najveće kašnjenje 53 ms, najveći red 2.8 s`,
nula odbacivanja; snimka govora 8.9% tišine (normalno).

**5b. Izgovor podataka i glas (16.12.2026)**

Da AI ne čita cifre („85 KM", „153x40"), alat sada vraća i **izgovornu verziju**:

| Polje iz alata | Primjer |
|---|---|
| `cijena` | „85 KM" |
| `cijena_izgovor` | „osamdeset pet maraka" |
| `dimenzije_izgovor` | „sto pedeset tri puta četrdeset" |
| `ukupno_izgovor` (narudžba) | „dvjesto pedeset pet maraka" |

`util/brojevi.ts` vodi računa o rodu („jedna marka", „dvije marke", „hiljadu dvjesto…").
U uputstvu piše da model čita `cijena_izgovor`, govori tempom razgovora i, kada poziva alat,
prvo kaže „Sekund, provjeravam." da kupac ne čeka u tišini.

**Glas:** dolazi iz **Google Gemini Live** (prebuilt glasovi: Aoede, Puck, Charon, Kore,
Fenrir, Leda, Orus, Zephyr). **Nije Azure.** Azure Neural TTS je ostao plan za Fazu 3
(`TTS_ENGINE=azure`, npr. `bs-BA-VesnaNeural`) i tada bi zvuk išao: Gemini (razumijevanje +
odgovor) → Azure (govor), što dodaje ~300-600 ms i drugi trošak.

Audicija glasova: `bash scripts/voice-audition.sh` → `.runtime/voices/*.wav`, pa izbor u
Postavkama (polje Glas).

**5c. Specifikacije, dimenzije i dostupnost po proizvodu (16.12.2026)**

Za svaki proizvod se iz javne ponude giga.ba uzima i čuva:

| Kolona | Sadržaj |
|---|---|
| `description` | puni opis (HTML → tekst) |
| `dims` | dimenzije iz naziva → varijanti → opisa (`153x40`) |
| `variants` (JSON) | sve varijante: naziv, šifra, cijena, **dostupno**, dimenzija, boja |
| `option_names` (JSON) | nazivi opcija (npr. Dimenzija, Boja) |

Stanje u bazi poslije sinhronizacije (3706 proizvoda): dimenzije 1043, opis > 100 znakova 3178.
Napomena: giga.ba storefront ima **jednu varijantu po proizvodu** (0 proizvoda sa više
varijanti), pa je dostupnost u praksi **po proizvodu**, a ne po boji.

Alati vraćaju obogaćene podatke:

* `pretrazi_proizvode`: `dostupno`, `dimenzije` + `dimenzije_izgovor`, `boje`, `materijal`,
  `kratki_opis` (prva rečenica), po potrebi `dostupnih_varijanti` / `nedostupne_varijante`
* `detalji_proizvoda`: `dostupnost_detaljno`, `dimenzije`, `boje`, `materijal`,
  `varijante[]` (svaka sa cijenom i dostupnošću), opis do 1200 znakova

Boja i materijal se vade i iz naziva/opisa (`nadjiBoje`, `nadjiMaterijal`), jer opis često
kaže „MDF ploče i drveta", „ratan", „bijela boja" i sl. Test: `bash scripts/test-specs.sh`.

**5d. Narudžba sa adresom, poštanskim brojem i količinskim popustom (16.12.2026)**

Redoslijed uzimanja podataka (ne preskače se, jedan podatak po rečenici):
ime → prezime → telefon (ponoviti cifru po cifru) → **adresa (ulica i broj)** →
**poštanski broj, a ako kupac ne zna — naziv grada**.

* `orders` tabela dobila kolone `adresa`, `postanski_broj`, `grad` (migracija u `Store.migrate()`)
* `zapisi_narudzbu` odbija narudžbu bez adrese i bez (poštanskog broja ILI grada) i vraća `nedostaje`
* u dashboardu (`/orders`) se vidi adresa; ako je nema, piše „nije uzeta"

**Količinski popust** (računa alat, ne model — model samo prenosi):

| Količina istog artikla | Popust |
|---|---|
| 1 | 0% |
| 2–4 | **5%** |
| 5–9 | **7%** |
| 10 i više | **10%** |

Popust važi samo za isti artikal (ista boja, iste dimenzije), ne sabira se sa drugim popustima,
i veći popust ne postoji. Alat vraća `popusti[]`, `ukupno_prije_popusta_km`, `popust_ukupno_km`,
`popust_ukupno_izgovor`, `ukupno_km`, `ukupno_izgovor`. Test: `bash scripts/test-discount.sh`.

**5e. Tačan transkript razgovora (16.12.2026)**

Problem: glas je dobro odgovarao, ali je transkript bio neupotrebljiv („Reci mi mám tedanš").
Dva uzroka i dvije popravke:

1. **Cijepanje na fragmente** — transkript se upisivao svakih 2,5 s kao nova poruka.
   Sada `Store.appendMessage()` nastavlja zadnju poruku istog govornika (do 30 s razmaka).
2. **Loše prepoznavanje bosanskog** u Gemini Live native-audio modelu.
   Sada gateway pamti PCM16 16 kHz audio kupca i na kraju poteza ga pošalje tekst-modelu
   (`GEMINI_TEXT_MODEL`, `gemini-3.5-flash-lite`) na tačnu transkripciju
   (`gemini/stt.ts`), pa prepiše zadnju korisnikovu poruku. Radi asinhrono — bez kašnjenja.

Mjereno: `bash scripts/test-transcript.sh` → **6/6 tačno** (sa č, ć, š, ž, đ), npr.
„Hoću da naručim dvije komode u bijeloj boji." i „Ne znam poštanski broj, ali znam da je grad Sarajevo."

Napomena: `gemini-3.5-flash-lite` odbija `thinkingConfig` (400 INVALID_ARGUMENT) — ne slati ga.

**5f. Alat za obračun — model više ne računa u glavi (16.12.2026)**

Simptom iz stvarnog poziva: AI je rekla „popust od 5% je uračunat" i onda navela **pogrešan**
ukupan iznos (124 KM pa 119 KM, tačno je 118,50 KM). Uzrok: model je sabirao sam.

Popravke:

* nova logika `products/pricing.ts` (`obracunaj`, `popustZaKolicinu`) — jedno mjesto za obračun,
  koriste ga i `izracunaj_ukupno` i `zapisi_narudzbu`
* novi alat **`izracunaj_ukupno`** sa parametrima `proizvodi[{naziv, kolicina, cijena}]`, vraća
  `ukupno_prije_popusta_km`, `popusti[]`, `popust_ukupno_km`, `ukupno_km` + izgovorne verzije + `dostava`
* pravilo u promptu (verzija 11): kada kupac pita ukupnu cijenu — obavezno alat, nikad računanje u glavi
* pravilo u bazi #14 dopunjeno istim zahtjevom

Mjereno (`bash scripts/test-total.sh`, stvarni model + alati):

```
[alat] izracunaj_ukupno -> ukupno 118.5 KM (popust 5.5)
AI: Vaša ukupna cijena je sto osamnaest maraka i pedeset feninga, sa popustom od pet maraka i pedeset feninga.
✓ PROŠLO | alat za obračun: da | tačan iznos: da | pogrešan iznos: ne
```

**5g. Dostava — privremeno pravilo (16.12.2026)**

Pravilo #15 (globalno, lako se isključi u dashboardu): dostava je **minimalno 10 KM** i obračunava se
**po težini pošiljke**; za tačan iznos najbolje je pitati operatera. Nikad se ne kaže da je dostava
besplatna i ne dodaje se u ukupan iznos procjenom modela. Alat `izracunaj_ukupno` vraća polje `dostava`
sa istim tekstom. (Stvarna tabela po težini ostaje u `data/knowledge.json`: do 10 kg 10 KM, do 20 kg 12 KM,
do 30 kg 15 KM, do 40 kg 25 KM, do 50 kg 30 KM.)

**5h. Logo GIGA.ba (17.12.2026)**

Zvanični znak GIGA.ba zamijenio je prethodni „AI CALL AGENT" logo u dashboardu.

* izvor: `Pasted-20261217-002300_preview_rev_1.png` (130×87, prozirna pozadina, crvena + crna)
* `dashboard/public/brand/giga-logo.png` — za svijetlu temu (original)
* `dashboard/public/brand/giga-logo-dark.png` — za tamnu temu (crni pikseli prebojeni u bijelo,
  crvena ostaje; napravljeno skriptom, ne ručno)
* `BrandLogo.tsx` bira verziju po temi; koristi se u `Sidebar`, `Gate` i `Curtain`
* favicon: `/brand/giga-logo.png`

Napomena: izvor je male rezolucije (130 px širine), pa se na velikim ekranima vidi blago mekše.
Za oštriji prikaz treba dati veći PNG (npr. 400–600 px širine) ili SVG.

**5i. Popravke dizajna 17.12.2026 (grid, mobilni, logo)**

* **Pokvaren grid na Pregledu**: `xl:grid-cols-[1.55fr_0.95fr_0.9fr]` je tražio 3 kolone,
  a stranica je imala 2 bloka → treća kolona (288 px) bila prazna, sadržaj stisnut u 496+304 px.
  Sada `xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]` → 700+404 px, bez prazne kolone.
* **Mobilni layout**: sidebar (248 px) se prikazivao i na telefonu, pa je sadržaj ostajao na
  142 px širine. Sidebar je sada `hidden lg:flex`, a nova komponenta `MobileBar` daje logo +
  vodoravnu navigaciju na malim ekranima (< 1024 px). Sadržaj: `px-4 py-5` na telefonu.
* **Logo** (konačno, izmjereno u browseru): `BrandLogo` (AI CALL AGENT) **114×76 px** u sidebaru
  (put: 66×44 → 78×52 → 114×76), `GigaMark` (GIGA.ba) **54×36 px** ispod njega. Sidebar 232 → 272 px.
  Na prijavi: logo 84×56 (naslovni 420×280), GIGA.ba znak 60×40. Mobilna traka: logo 72×48, znak 48×32.
  Brend blok je **centriran**: oba logotipa su na sredini trake (izmjereno odstupanje 0,5 px od centra),
  između njih tanka linija, ispod natpis `korisnička podrška`. Mobilna traka centrira par logo + znak
  kao cjelinu (grupa centrirana na sredinu ekrana).
* Provjereno mjerenjem u pravom browseru (Chrome, `agent-browser`) na **390×844, 768×1024,
  1440×900 i 1920×1080**, na svih 7 ruta: nema vodoravnog prelivanja, nema praznih grid kolona,
  nema odsječenog sadržaja. Snimke: `.runtime/shots/`.

**5j. Sređivanje tabova, zaglavlja i mreža (17.12.2026)**

* **Dupli padding**: `/orders` i `/rules` su imali `space-y-6 p-8` povrh layoutovih `px-10 py-7`
  → sadržaj je bio uvučen ~32 px u odnosu na ostale strane. Sada svi koriste `space-y-5`.
* **Tabovi**: prije su stajali sami iznad naslova, kao „pilula koja lebdi" (rounded-xl + backdrop-blur
  + obojeni badge). Sada su **segmentni prekidač u redu sa naslovom** (desno): `rounded-lg`,
  jedina aktivna površina, broj umjesto badge-a (`mono tabular-nums`), klizni indikator 180 ms,
  `role="tablist"`. Footer/`backdrop-blur` uklonjen.
* **Zaglavlje strane**: uklonjeni numerički prefiksi („03 · prodaja" → „prodaja"); `items-end` →
  `items-start` da se tabovi poravnaju sa naslovom, ne sa dnom bloka.
* **Dugme „Osvježi sa giga.ba"** premješteno iz posebnog reda (bilo je samo desno poravnato, sa
  prazninom lijevo) u zaglavlje, uz tabove.
* **Brend u sidebaru**: umjesto dva logotipa jedan pod drugim — **jedan red**:
  AI CALL AGENT (44 px) | tanka linija | GIGA.ba znak (24 px).
* Provjereno mjerenjem na 1440×900 i 390×844, svih 6 ruta: nema praznih grid kolona, nema
  prelivanja, tabovi poravnati sa naslovom.

**6. Ulazni put 8 kHz → 16 kHz (razumijevanje naziva)**

Linearna interpolacija je ostavljala „slike" spektra iznad 8 kHz — model ih čuje kao
izobličenje i pogrešno prepoznaje nazive. Zamijenjeno FIR interpolacijom (32 tapova):

| | Linearno (prije) | FIR (sada) |
|---|---|---|
| Osnovni ton 3 kHz | 0.3457 | 0.4782 |
| Slika na 5 kHz | 0.1543 | 0.0013 |
| Slika na 11 kHz | 0.1543 | 0.0013 |

Izobličenje: **−99.1%**. Efekat na prepoznavanje (test `bash scripts/test-asr.sh` —
Gemini izgovori rečenicu, spusti na 8 kHz, vrati na 16 kHz, pa transkribuje):

| | Prepoznati ključni nazivi |
|---|---|
| Linearno (prije) | **5/9** — „pulsar ormariko moda… giga lajn" |
| FIR (sada) | **8/9** — „pulsar ormaric komoda bijela 153… giga line trpezarijski sto" |

**Naredbe za provjeru:**

```bash
bash scripts/test-latency.sh          # ms od javljanja do prvog glasa
bash scripts/test-audio-quality.sh    # šum/aliasing u 24k->8k konverziji
bash scripts/test-asr.sh              # da li model razumije nazive kroz telefon
bash scripts/test-availability.sh     # da li tačno prenosi dostupnost
```

---

## 9b. Dizajn sistem i animacije (16.12.2026)

**Brend boje** (izvučene iz giga.ba logotipa, `dashboard/public/giga-logo.jpg`):

| Token | Vrijednost | Upotreba |
|---|---|---|
| `brand-600` | `#E9242E` | glavni akcenat — dugmad, aktivni tab, crte |
| crna | `#171717` / `#08080A` | tekst (light), pozadina (dark) |
| bijela | `#FFFFFF` | pozadina (light) |

Boje su u CSS varijablama (`globals.css`), pa `dark`/`light` mijenja samo klasu na `<html>`:
`--ink-950/900/850/800`, `--line`, `--fg`, `--fg-muted`, `--fg-faint`, `--shadow-panel`.
Tema se pamti u `localStorage` (`giga-theme`) i poštuje sistemsku postavku; skripta u `<head>`
postavlja klasu prije prvog rendera (nema bijeska pogrešne teme).

**Animacije — biblioteka `motion` (bivši Framer Motion, v15)**

| Efekat | Kako |
|---|---|
| **Zavjesa** (vertikalno otvaranje) | `components/Curtain.tsx` — dvije crne ploče, gornja ide gore, donja dolje, crvena linija na spoju. Igra se pri prvom ulasku u sesiju, na `?curtain=1`, ili dugmetom „Pusti zavjesu" u sidebaru |
| Prelaz stranice | `components/PageTransition.tsx` — sadržaj ulazi sa `blur + y`, na vrhu preleti crvena traka |
| Tab → tab | `components/TabBar.tsx` — crveni „pilul" klizi na novo mjesto (`layoutId`) |
| Aktivna stavka menija | `layoutId="nav-active"` u sidebaru |
| Paneli i kartice | `motion.section` ulazak sa 10 px podizanjem + `edge-glow` crvena linija na vrhu pri hoveru |
| Prekidač teme | klizač na opruzi (`type: spring`) |

Sve animacije poštuju `prefers-reduced-motion` (globals.css) — korisnici koji to traže ne vide ih.

**Šta se koristi u 2026/2027 (provjereno 16.12.2026)**

* **shadcn/ui** je najkorišćenija UI biblioteka na novim sajtovima (2,3% svih novih sajtova,
  85% kategorije), a od jula 2026. podrazumijevano radi na **Base UI** (Radix je opcija).
  Devet od deset shadcn sajtova koristi Tailwind.
* Zato je naš panel namjerno „smiren": Tailwind tokeni, hairline ivice, malo akcenta —
  bez brutalističkih detalja koji su bili u prvoj iteraciji (uglovi, tikovi, gusto zrno).

**Brend i ime (16.12.2026, druga iteracija)**

Naziv proizvoda u panelu je **AI CALL AGENT** (ispod: `giga.ba · podrška`), a ne više
„GIGA AI VOICE“. Vizuelni jezik: grafit/crna + papir/bijela + giga.ba crvena `#E9242E`,
hairline linije, brutalistički uglovi panela, velika serif tipografija
(Instrument Serif) uz JetBrains Mono za podatke i Inter za UI (`next/font`).

Dodatno: `lenis` (glatko skrolovanje sadržaja) i svjetlo koje prati kursor.

**Prijava (lozinka)**

Panel se otvara tek nakon šifre, koja se provjerava **na gatewayu** (ne u browseru):

```
POST /api/auth/login   { password }  -> { ok, token, expiresAt }   (pogrešno: 401)
GET  /api/auth/check?token=...       -> { ok }
POST /api/auth/logout  { token }
```

Šifra: `DASHBOARD_PASSWORD` u `.env` (default `8730`). Sesije traju 12 h i drže se u memoriji
gatewaya (restart = svi odjavljeni). Nakon uspješne prijave igra se zavjesa.
U sidebaru je „Odjavi se".

**Struktura**

```
app/layout.tsx        ThemeProvider + Gate + Curtain + Sidebar + PageTransition + Chrome
components/ThemeProvider.tsx   dark/light + localStorage + init skripta
components/Curtain.tsx         vertikalna zavjesa + playCurtain()
components/PageTransition.tsx  prelaz stranice + crvena traka
components/TabBar.tsx          animirani tabovi (Baza proizvoda / Narudžbe)
components/ui.tsx              Panel, Stat, Badge, PageHeader sa animacijama
```

---

## 9c. Telefon u browseru (WebRTC) — zamjena za MicroSIP

Na stranici **Live test** postoji tastatura koja zove AI direktno iz browsera.
MicroSIP/XLite više nije potreban.

```
browser ──SIP preko WebSocketa──▶ Asterisk HTTP server  http://127.0.0.1:8090/ws
        ──WebRTC (DTLS-SRTP)───▶ zvuk (Opus)  ──▶ Asterisk transkodira u ulaw ──▶ AI (Stasis)
```

**Asterisk (`asterisk/pjsip.conf`)**

```ini
[transport-ws]        ; WebSocket konekcije prima ugrađeni HTTP server (http.conf :8090) na /ws
type=transport
protocol=ws
bind=0.0.0.0:8088     ; formalno; stvarni prijem ide preko HTTP servera

[2001](endpoint-webrtc)  ; browser telefon
; webrtc=yes, media_encryption=dtls, dtls_auto_generate_cert=yes,
; ice_support=yes, rtcp_mux=yes, allow=opus,ulaw, direct_media=no
; šifra: giga-web-2001
```

Bitno: **browseri ne mogu SIP preko UDP** — samo WebSocket + WebRTC (obavezno DTLS-SRTP).
Zato je `res_pjsip_transport_websocket` taj koji prihvata `/ws` na HTTP portu, a ne na 8088.

**Dashboard (`components/WebPhone.tsx`, `sip.js` v0.21)**

* registracija kao `2001` (`ws://127.0.0.1:8090/ws`), obnavlja se automatski
* tastatura 0-9 * #, poziv na 600, tajmer, utišavanje mikrofona, prekid
* DTMF tokom razgovora
* indikator nivoa dolaznog zvuka
* radi na `http://127.0.0.1:3007` (mikrofon je dozvoljen na localhostu)

**Test:** `bash scripts/test-webrtc.sh` (registracija preko WS; zvuk samo u browseru).

**Zašto se prvo nije čuo glas AI (i šta je popravljeno)**

Transkript se pojavljivao jer ga daje Gemini, nezavisno od zvuka u browseru. Sam zvuk
nije stizao do zvučnika iz dva razloga:

1. **Track dolazi poslije uspostave poziva.** Kod je čitao `getReceivers()` samo jednom,
   u trenutku `Established`, kada je lista još prazna → `<audio>` nikad ne dobije stream.
   Sada se sluša `peerConnection` događaj `track` i provjerava još 2× (400 ms, 1200 ms).
2. **Automatsko puštanje zvuka.** Ako browser blokira `play()`, u telefonu se pojavi
   dugme „klikni da uključiš zvuk" i status `zvuk primljen / čekam zvuk…`.


## 10. Sigurnost i privatnost (Faza 1)

* Sve tajne samo u `.env` (nikad u kodu, nikad na frontendu; dashboard dobija samo
  "configured: true/false").
* ARI je vezan na lokalni interfejs sa vlastitim kredencijalima; nije izložen prema internetu.
* Softphone kredencijali su očigledno dev vrijednosti (`dev1001`), dokumentovano.
* Transkripti su lokalni; `CALL_RETENTION_DAYS` briše stare testne pozive.
* Katalog: samo javni `giga.ba`, sa User-Agent-om koji identifikuje svrhu, bez paralelnih
  zahtjeva, sa pauzom između stranica (poštuje `robots.txt` — `Allow: /` za javni katalog).
* Nikakav pristup GigaHub-u, 3CX-u, BH Telecomu, narudžbama ili ličnim podacima kupaca.
