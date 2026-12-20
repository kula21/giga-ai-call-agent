# 3CX integracija — tehnički brief

Za: direktora (programer) i 3CX administratora · 20.12.2026.

---

## 1. Šta je napravljeno — komponente

```
                    POTS/mobilna mreža
                           |
                 BH Telecom SIP trunk  (ne diramo)
                           |
                    +-------------+
                    |   3CX       |  call centar, agenti u browseru (WebRTC)
                    +------+------+
                           |  SIP (UDP/TCP 5060 ili TLS 5061)  <- nova ekstenzija 9001
                           |  RTP  (G.711 µ-law, 8 kHz)
                    +------v--------------------------------------------+
                    |  Asterisk 22.5.2  (WSL2, Ubuntu)                   |
                    |   SIP 5160/UDP · ARI 8090 (localhost)              |
                    |   RTP 12000-12199                                  |
                    |   dialplan: [from-3cx] -> Stasis(giga-voice,main)  |
                    +------+---------------------------------------------+
                           |  ARI WebSocket + externalMedia (UnicastRTP)
                           |  audio: 8k ulaw <-> 16k PCM (Gemini) <-> 24k PCM
                    +------v---------------------------------------------+
                    |  Gateway (Node 22, TypeScript, port 4001)          |
                    |   CallSession: RTP, jitter, barge-in, snimke       |
                    |   Gemini Live (native audio) + alati (tools)       |
                    |   SQLite (WAL) + FTS5 katalog                      |
                    +------+---------------------------------------------+
                           |  HTTP /api/*
                    +------v---------------------------------------------+
                    |  Dashboard (Next.js 15, port 3007, login)          |
                    +----------------------------------------------------+
```

### Zašto baš tako

| Odluka | Razlog |
|---|---|
| Asterisk + ARI `externalMedia` (ne AudioSocket/EAGI) | oficijelan put, dekodiran audio ide preko RTP-a; kasnije se isto ponaša i sa 3CX-om |
| G.711 µ-law (PT 0), 8 kHz | Asterisk odbija `slin` preko ovog RTP-a; µ-law je najkompatibilniji sa 3CX-om i BH trunkom |
| Resampling 8k ↔ 16k (Gemini ulaz) ↔ 24k (Gemini izlaz) | Gemini Live radi na 16/24 kHz; SIP ostaje 8 kHz |
| FIR filteri u oba smjera | −81,6 % šuma na izlazu, −99,1 % imaginga na ulazu; ASR tačnost 5/9 → 8/9 |
| Gemini `gemini-2.5-flash-native-audio-latest` | jedini model koji stabilno razumije bosanski; blokirani modeli koji se spoje ali daju 0 audio |
| Tekstualni model (`gemini-3.5-flash-lite`) za transkript i namjeru | Live ASR na bosanskom je nepouzdan; tekstualni model ispravlja i strukturira |
| SQLite na WSL disku (`/home/<user>/giga-data`) | `/mnt/e` (9p) strukturno kvari SQLite — bili su `database disk image is malformed` |
| Lokalni barge-in po nivou signala | Gemini `interrupted` signal nije pouzdan dok čita duge liste |

### Brojevi (mjereno)

| Parametar | Vrijednost |
|---|---|
| Prvi glas | 1,7–2,1 s od preuzimanja poziva |
| Prekidanje govorom | detekcija 180 ms iznad −30 dBFS, fade-out 25 ms |
| Paralelni pozivi | `maxConcurrent = 5` (konfigurabilno) |
| Katalog | 3.706 proizvoda, FTS5, osvježavanje 60 min |
| Snimke | dvije staze (kupac / agent), µ-law WAV 8 kHz |
| Potrošnja | `usageMetadata` po krugu → `calls.tokens_in/out` → `/api/status` |

---

## 2. Kako je 3CX poziv tehnički obrađen

1. 3CX šalje INVITE na naš Asterisk (ekstenzija `9001`, naš `endpoint 3cx`).
2. Dialplan `[from-3cx]`: `Stasis(giga-voice,main)`.
3. Gateway (ARI) preuzima kanal, otvara `externalMedia` u `UnicastRTP` → dobija sirovi RTP.
4. `CallSession`: µ-law → PCM 8k → resample 16k → Gemini Live (`sendAudio`).
5. Gemini vraća 24k PCM → resample na 8k → µ-law → pacing u 20 ms frejmove → RTP ka 3CX-u.
6. Alati (`pretrazi_proizvode`, `zapisi_narudzbu`, `izracunaj_ukupno`, `prebaci_na_zaposlenika`) izvršavaju se **na serveru**; model dobija samo pripremljene podatke.
7. Transfer na čovjeka: ARI `redirect`/`originate` na broj reda → 3CX dalje radi svoj posao (queue, agenti u browseru).

Latentni budžet: 3CX leg dodaje ~20–40 ms; ostatak je Gemini (mreža + prvi zvuk modela) — zato je realan cilj **< 2 s**, ne < 1 s.

---

## 3. Šta je već implementirano (provjereno testovima)

| Sloj | Detalj | Dokaz |
|---|---|---|
| Telefonija | Asterisk 22, ARI, `externalMedia`, RTP jitter, hangup handler | `scripts/selftest-media.sh`, `selftest-call.sh` |
| Audio | µ-law, resampling, FIR, pacing, mekano gašenje (fade) | `test-bargein.sh` (red 32.000 B → 200 B) |
| AI | Gemini Live native audio, reconnect do 3×, anti-hallucination guard | stvarni pozivi, 163 |
| Pretraga | FTS5 + varijante (jednina/množina) + porodice + brend fuzzy + cijena + fallback cijelog kataloga | `test-relevance.sh` 12/12, `_coverage.ts` ~97 % |
| Razumijevanje | LLM sloj: rečenica → {vrsta, brend, boja, dimenzija, cijena} | log `Namjera:` |
| Narudžbe | state machine u `order_drafts`, obavezno polje po polje, auto-popuna poštanskog/grada/adrese | `test-order.ts` 4/4 |
| Popust | 2–4 = 5 %, 5–9 = 7 %, 10+ = 10 % (ne kombinuje se) | `test-discount.sh` 7/7 |
| Sigurnost | `.env` van gita, ARI samo localhost, dashboard login | `git grep` = 0 tajni |
| Ops | `verify.sh` (11 provjera), `check-key.sh`, `diagnose.sh` | prolazi |

---

## 4. Dvije arhitektonske opcije za 3CX — i zašto biramo A

### A) Naš Asterisk se registruje kao **jedna ekstenzija** u 3CX-u (preporučeno)

- 3CX nas tretira kao **agenta** — isto kao browser agenta.
- Transfer na čovjeka = običan transfer u red (3CX radi queue logiku).
- Ne diramo BH Telecom trunk ni inbound rute.
- Zahtjev prema 3CX: **jedna ekstenzija** (nema trunk podešavanja, nema SBC-a).

### B) 3CX šalje pozive na **naš SIP trunk**

- 3CX admin pravi SIP trunk ka nama (Generic, auth po IP).
- Transfer nazad zahtijeva **outbound trunk** ka 3CX-u i njihovu allowlistu.
- Više posla i više mjesta za grešku u NAT-u.

**Izbor: A.** Manje konfiguracije, manje rizika, isti efekat.

---

## 5. Šta tačno tražimo od 3CX administratora

### 5.1 Ekstenzija

| Parametar | Vrijednost / napomena |
|---|---|
| Tip | **Generic SIP Phone** (ne „3CX Client/App") |
| Broj | `9001` (ili slobodan po dogovoru) |
| Auth ID + Password | oba nam trebaju; koristimo ih u `pjsip.conf` (`auth_type=userpass`) |
| Ime | `AI Agent` |
| Provisioning | **ne** (mi ručno unosimo SIP parametre) |
| U rute | **ne** — dok test ne prođe |
| Video | isključeno |
| Snimanje na 3CX strani | isključeno (mi snimamo na svojoj strani) |

### 5.2 Transport i šifrovanje

| Pitanje | Šta nam odgovara |
|---|---|
| Transport | **UDP 5060** (najjednostavnije) ili **TCP 5060**; **TLS 5061** — podržavamo, ali traži da uvezemo njihov CA |
| SRTP | poželjno **isključeno** za prvi test (µ-law u čistom RTP-u); ako je obavezno — javite, uključujemo SDES |
| Kodeci | **G.711 µ-law (PCMU)** primarno, `alaw` rezervno; **bez opusa** za ovaj leg (naš pipeline je 8 kHz) |
| DTMF | RFC4733 (inband ne treba) |
| „Allow only local (LAN) connections" | mora biti **isključeno** (naš server nije u njihovom LAN-u) |

### 5.3 Red za transfer

| Podatak | Zašto |
|---|---|
| Broj reda / ring grupe (npr. `800`) | AI prebacuje poziv tamo kad kupac traži čovjeka |
| Da li je dozvoljen **blind transfer / REFER** sa te ekstenzije | ako nije, radimo `ARI originate` na broj reda (jednako funkcioniše) |

### 5.4 Mreža

| Protokol | Port | Napomena |
|---|---|---|
| SIP | UDP/TCP **5160** (naša strana) | 5060 je slobodan ako im je lakše — mijenja se u `pjsip.conf` |
| RTP | UDP **12000–12199** | simetrični RTP je uključen |
| Izvor | njihove **javne IP adrese** | za našu allowlistu/identify |

---

## 6. Mreža — tri varijante, izabrati jednu

| Varijanta | Kako | Šta treba na našoj strani |
|---|---|---|
| **1. WireGuard tunel (preporučeno)** | 3CX host ↔ naš server, privatne IP (npr. `10.66.0.1/2`) | `bind` ostaje 5160 na tunel IP; nema port forwarda |
| **2. Javna IP + port forward** | UDP 5160 + 12000–12199 → naš server | `pjsip.conf`: `external_signaling_address`, `external_media_address`, `local_net` |
| **3. VPS sa javnom IP** | gateway na VPS-u, 3CX tamo | isto kao 2, plus migracija baze i servisa |

Bitno za varijantu 2: bez `external_media_address` 3CX neće čuti zvuk (SDP nosi privatnu IP).

---

## 7. Testni protokol (svaki korak ima dokaz)

### Korak 0 — priprema (mi)

```bash
# u .env upisati:
THREECX_HOST=giga.3cx.hr
THREECX_PORT=5060
THREECX_EXT=9001
THREECX_AUTHID=9001
THREECX_PASS=<lozinka>

wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/3cx-enable.sh"
```

Skripta pravi `asterisk/pjsip-3cx.conf`, dodaje `#include`, radi `pjsip reload` i ispiše registraciju.

### Korak 1 — registracija

```bash
wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/ast-cli.sh 'pjsip show registrations'"
# očekivano: 3cx  sip:9001@giga.3cx.hr  Registered
```

### Korak 2 — 3CX vidi našu ekstenziju

U 3CX Admin Console → Users → 9001 → mora pisati **Registered / SIP device online**.
Ako ne: pogledati `wsl tail -40 /mnt/e/giga-ai-voice/.runtime/asterisk-console.log` (401/403 = pogrešna lozinka, timeout = mreža).

### Korak 3 — poziv na AI (bez ikakve rute)

Sa **interne ekstenzije** (browser agent) pozvati `9001`.

Dokazi koje gledamo:

```bash
# 1) Asterisk je primio poziv
wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/ast-cli.sh 'core show channels concise'"

# 2) gateway je preuzeo i ima RTP
wsl bash -lc "cd /mnt/e/giga-ai-voice && tail -f .runtime/gateway.log | grep -E 'StasisStart|rtpIn|rtpOut|Poziv'"

# 3) u dashboardu: Pozivi → novi poziv sa transkriptom
```

Kriteriji prihvatanja: AI se javi < 2,5 s, zvuk u oba smjera, cijena iz kataloga tačna,
prekidanje govorom radi (agent utihne u < 300 ms).

### Korak 4 — transfer na čovjeka

Kupac kaže „želim razgovarati s čovjekom" → AI poziva broj reda (`THREECX_RED`).
Dokaz: poziv nestaje sa naše strane (`core show channels` prazan), a u 3CX call logu se vidi
dolazni poziv na red sa istim Caller ID-em.

### Korak 5 — puštanje (3CX strana)

| Faza | Šta 3CX admin radi | Koje pozive dira |
|---|---|---|
| 5a | noćna ruta / van radnog vremena → `9001` | samo noćne |
| 5b | IVR prva opcija → `9001` | sve, uz odobrenje direktora |
| 5c | član reda (ring group) | pozive kad su ljudi zauzeti |

### Rollback (jedna komanda)

```bash
wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/3cx-enable.sh disable"
```
U 3CX-u: ukloniti rutu. Sistem se vraća u prethodno stanje za < 1 min.

---

## 8. Ograničenja koja treba znati prije puštanja

| Ograničenje | Detalj | Rješenje (Faza 4) |
|---|---|---|
| Host | Windows PC + WSL2 (`networkingMode=mirrored`), mora biti uključen | Linux server / VPS |
| Servisi | pokreću se skriptom, nema systemd/PM2 auto-restart | systemd unit + watchdog |
| Baza | SQLite (WAL) — dovoljno za jednu lokaciju | PostgreSQL ako više instanci |
| Paralelno | `maxConcurrent = 5`, RTP opseg 200 portova (=~100 poziva) | proširenje opsega + CPU limit |
| TLS dashboard | HTTP na 3007, LAN only | reverse proxy + TLS |
| Potrošnja | praćenje po pozivu, nema tvrdog dnevnog limita | dnevni cap + alert |
| Snimke | lokalni disk, bez retencijske politike | retencija + pristanak kupca (pravilo) |

---

## 9. Jednostavna rečenica za kraj razgovora

> „Sa vaše strane treba jedna ekstenzija `9001` i broj reda za transfer. Mi se registrujemo kao
> SIP telefon, primamo poziv kroz `Stasis`, obrađujemo audio i po potrebi transferiramo u vaš red.
> Test radimo dok ekstenzija nije u nijednoj ruti — pravi pozivi ne prolaze kroz AI. Rollback je
> jedna komanda i uklanjanje rute."
