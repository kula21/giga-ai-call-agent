# Tehnički detalji — šta je napravljeno i šta treba da urade oni

Verzija: 20.12.2026. · Publika: programer (direktor) i 3CX administrator.

---

# DIO 1 — ŠTA JE NAPRAVLJENO (sloj po sloj)

## 1.1 SIP sloj (Asterisk 22.5.2, WSL2 Ubuntu)

**Zašto WSL2:** razvoj na Windows računaru bez dual-boota; Asterisk 22 iz Ubuntu repozitorija.
Poznata zamka: `asterisk.ctl` (Unix socket) ne radi na `/mnt/e` (9p), zato se `astrundir` vodi na
nativni Linux direktorij (`~/.giga-ai-voice/run`), a konfiguracija ostaje u projektu.

**Transporti:**

| Transport | Port | Namjena | Napomene |
|---|---|---|---|
| `transport-udp` | **5160/UDP** | interni softphone, 3CX | 5060 nije korišten da se ne dira sistemski Asterisk |
| `transport-ws` | 8088 (WS) preko HTTP 8090 `/ws` | WebRTC klijent u browseru | DTLS-SRTP obavezan |

**Endpoint šabloni:**

```
[endpoint-internal]  context=local-phones
  disallow=all · allow=ulaw,alaw
  direct_media=no        <- OBAVEZNO: audio uvijek kroz Asterisk (inače AI ne čuje)
  rtp_symmetric=yes · force_rport=yes · rewrite_contact=yes
  dtmf_mode=rfc4733 · timers=yes · allow_transfer=yes

[aor-internal]  max_contacts=2 · remove_existing=yes · qualify_frequency=30

[endpoint-webrtc]  context=local-phones · allow=opus,ulaw
  webrtc=yes · media_encryption=dtls · dtls_auto_generate_cert=yes · dtls_setup=actpass
  ice_support=yes · rtcp_mux=yes
```

**Ekstenzije:** `1001`, `1002` (softphone), `2001` (WebRTC), `600` = AI (dialplan → Stasis).

**3CX leg (pripremljeno, čeka podatke):**

```
[3cx]  type=registration  transport=transport-udp
       server_uri=sip:<FQDN>:<PORT>   client_uri=sip:<EXT>@<FQDN>:<PORT>
       line=yes   endpoint=3cx
[auth3cx]  auth_type=userpass  username=<AUTHID>
[3cx](endpoint-internal)  context=from-3cx
[3cx](aor-internal)       contact=sip:<EXT>@<FQDN>:<PORT>
[identify3cx]  match=<njihova IP>
```

## 1.2 RTP sloj

- Opseg: **12000–12199** (`asterisk/rtp.conf`), simetrični RTP.
- Kodek na žici: **G.711 µ-law, payload type 0**, 8 kHz, frejm 20 ms = 160 uzoraka = **160 bajtova**.
- Zašto µ-law, a ne `slin`: Asterisk odbija `slin` preko ovog RTP puta; µ-law je i najkompatibilniji
  sa 3CX-om i BH trunkom.
- Audio iz Asteriska prema gateway-u ide preko ARI `externalMedia` → `UnicastRTP` (Asterisk šalje RTP
  na naš UDP port; mi ga čitamo i pišemo). Nema AudioSocketa ni EAGI.
- Jitter: frejmovi se primaju u 20 ms ritmu; izlaz se **pakuje u ritmu** (pace tick), sa brojačem
  zakašnjelih tikova; red se krati na 25 s (telefon ne prima beskonačan bafer).
- Snimanje: dvije µ-law WAV staze (kupac / agent), bafer 16 kB, na Linux disku.

## 1.3 Audio obrada (gateway)

```
dolaz:   RTP µ-law 8k → tabela dekodiranja → PCM16 8k
         → FIR anti-imaging → resample 8k→16k → PCM16 16k → Gemini (sendAudio)
odlaz:   Gemini 24k PCM16 → FIR anti-alias → resample 24k→8k → PCM16 8k
         → µ-law → pacing u 20 ms frejmove → RTP
```

Mjerenja sa stvarnih poziva: izlazni šum −81,6 %, ulazni imaging −99,1 %, tačnost prepoznavanja
5/9 → 8/9. Barge-in: nivo ulaza > **−30 dBFS** duže od **180 ms** dok agent govori → gasi red,
`Gemini.interrupt()`, `suppressOutUntil = +400 ms`, **fade-out 25 ms** (bez pucanja u zvuku).

## 1.4 ARI kontrolni sloj

- Aplikacija: `giga-voice`, ARI samo na **127.0.0.1:8090**, korisnik iz `.env`.
- Tok: `StasisStart` → `CallManager` pravi `CallSession` → `channels.externalMedia(app, ...)`
  (format `ulaw`, direction `both`) → `bridges.create` + `addChannel`.
- `hangup_handler_push=giga-hangup` u dialplanu garantuje čišćenje i kad poziv pukne.
- Transfer na čovjeka: ARI `channels.redirect` / `originate` na broj reda (kod 3CX-a to je običan transfer).

## 1.5 Gateway (Node 22, TypeScript, port 4001)

| Modul | Odgovornost |
|---|---|
| `ari/client.ts` | REST + WebSocket ka Asterisku |
| `calls/CallManager.ts` | prijem poziva, `maxConcurrent=5`, čišćenje |
| `calls/CallSession.ts` | RTP, resampling, pacing, barge-in, snimke, transkript, guard-ovi |
| `gemini/live.ts` | Gemini Live sesija (audio in/out, alati, transkripti, usage) |
| `gemini/tools.ts` | 5 alata + sva serverska logika pretrage i narudžbe |
| `gemini/intent.ts` | razumijevanje rečenice → struktura (vrsta, brend, boja, cijena) |
| `gemini/stt.ts` | tačan transkript (tekstualni model), odbija druga pisma |
| `gemini/rules.ts`, `ruleTriggers.ts` | pravila administratora i trigger riječi |
| `gemini/health.ts` | stanje ključa/kvote/billinga + ljudsko objašnjenje |
| `products/relevance.ts` | fold, tokeni, STOP, porodice, varijante, Dice, ocjena |
| `products/pricing.ts` | popust i ukupna cijena |
| `store/db.ts` | SQLite, FTS5, migracije, narudžbe, pravila, potrošnja |
| `http/server.ts` | REST API za panel |
| `util/brojevi.ts` | brojevi i mjere izgovoreni riječima |

## 1.6 AI sloj

- Model: **`gemini-2.5-flash-native-audio-latest`**, glas **Aoede**, VAD 300 ms.
  Modeli koji se spoje ali vraćaju 0 audio su **blokirani u kodu**.
- Sistem prompt **v44** (prodajne tehnike, zabranjene fraze, pravila narudžbe, pravila završetka).
- Alati: `pretrazi_proizvode`, `detalji_proizvoda`, `izracunaj_ukupno`, `zapisi_narudzbu`,
  `prebaci_na_zaposlenika`. Model nikad ne računa i ne pamti podatke — sve dobija pripremljeno.
- Zaštite: anti-hallucination (govori o artiklu bez alata → ispravka), vezivanje za rezultat alata
  (naziv koji alat nije vratio → ispravka), lažna potvrda narudžbe → ispravka, nerazumljiv govor →
  traži ponavljanje.
- Reconnect: do 3 pokušaja, pozdrav samo jednom po pozivu.
- Potrošnja: `usageMetadata` po krugu → `calls.tokens_in/out` → `/api/status` → panel.

## 1.7 Podaci

Tabele: `products`, `products_fts` (FTS5), `calls`, `call_messages`, `ai_rules`, `orders`,
`order_drafts`, `settings`, `catalog_sync`.

- Katalog: `https://giga.ba/products.json`, paginirano (15 strana, **3.706 proizvoda**), osvježavanje
  svakih **60 min**.
- Pretraga: FTS5 bez dijakritike + varijante (jednina/množina), porodice artikala, korekcija brenda
  (Levenshtein, uz zaštitu običnih riječi), filter cijene (tačna/raspon/budžet), fallback cijelog
  kataloga po korijenima riječi.
- Narudžba: `order_drafts` čuva stanje; polja se popunjavaju jedno po jedno; poštanski/grad/adresa
  se dopunjavaju i iz kupčeve rečenice.
- Baza je na **Linux disku** (`/home/<user>/giga-data/`) jer `/mnt/e` kvari SQLite.

## 1.8 Panel (Next.js 15, port 3007)

Stranice: status, pozivi, detalj poziva (transkript + alati), narudžbe (promjena statusa, brisanje),
proizvodi, pravila (uređivanje), podešavanja. Pristup preko lozinke; API ide preko istog domena
(`/api/gw/*` → gateway), bez CORS-a.

## 1.9 Operativne skripte i testovi

| Skripta | Šta dokazuje |
|---|---|
| `start.ps1` | podiže Asterisk + gateway + panel, provjerava sve tri |
| `verify.sh` | 11 provjera prije rada (Asterisk, ARI, SIP, baza, katalog, model) |
| `check-key.sh` | ključ u `.env`, gateway restartovan, Google prihvata ključ |
| `test-relevance.sh` | 12/12 pretraga |
| `test-order.sh` | 4/4 narudžba (ime→prezime→telefon→adresa→pošta) |
| `test-bargein.sh` | red 32.000 B → 200 B, 1 prekid |
| `test-discount.sh` | 7/7 popust |
| `test-latency.sh` | prvi glas 1,7–2,1 s |
| `_coverage.ts` | pokrivenost kataloga ~97 % |
| `3cx-enable.sh` | registracija ka 3CX-u (i `disable` za rollback) |

---

# DIO 2 — ŠTA ONI MORAJU URADITI (3CX), DO DETALJA

## 2.1 Ekstenzija za AI

**3CX Admin Console → Users → Add User → Create new extension**

| Polje | Vrijednost | Zašto |
|---|---|---|
| First name | `AI` | preglednost u logu |
| Last name | `Agent` | preglednost u logu |
| Extension Number | `9001` | bilo koji slobodan; mi ga upisujemo u `.env` |
| Email | prazno | ne šaljemo ništa |
| Auth ID | `9001` (ili drugačiji — javiti nam) | koristi se u `[auth3cx]` |
| Password | generisati, **poslati nam** | SIP autentikacija |
| Provisioning | **ne** (nema telefona) | mi unosimo SIP parametre ručno |
| Options → Disable Video | **uključiti** | ne šaljemo video |
| Options → „Allow only local (LAN) connections" | **isključiti** | naš server nije u njihovom LAN-u |
| Options → SRTP/šifrovanje | javiti nam stanje | ako je obavezno, uključujemo SDES |
| Forwarding Rules | „Ring my extension" | nema preusmjeravanja |
| U ring grupe / IVR / inbound rute | **NE dodavati** | test bez rizika |

## 2.2 Transport, kodeci, DTMF

| Parametar | Tražimo | Napomena |
|---|---|---|
| Transport | **UDP 5060** (alternativa TCP 5060) | mi šaljemo registraciju sa UDP 5160 |
| TLS 5061 | samo ako je obavezno | tada nam treba njihov CA certifikat |
| SRTP | isključeno za prvi test | µ-law u čistom RTP-u je najstabilniji |
| Kodeci | **PCMU (µ-law)**, `PCMA` rezervno | naš pipeline je 8 kHz; **bez opusa** na tom legu |
| DTMF | **RFC4733** | inband ne koristimo |
| Video | isključeno | — |
| NAT / „PBX delivers audio" | uključeno (default) | audio ide kroz centrale |

## 2.3 Red za transfer (kad kupac traži čovjeka)

**3CX Admin Console → Call Handling → Ring Groups → Add**

| Polje | Vrijednost |
|---|---|
| Name | `Prodaja` (ili postojeći) |
| Extension number | npr. `800` — **ovaj broj nam treba** |
| Ring strategy | postojeća (najduže čeka / svi zvone) |
| Members | samo ljudi (AI **ne** ide u red dok ne odobrimo) |
| Ring time | po njihovoj politici |
| „Destination if no answer" | kako im je sada |

**Alternativa:** ako već postoji red u koji agenti rade, samo nam pošalju njegov broj — ne treba
praviti novi.

## 2.4 Mreža — jedna od tri varijante

**Varijanta 1 — WireGuard tunel (preporučeno)**

1. Oni instaliraju WireGuard na 3CX host (ili na ruter ispred njega).
2. Mi generišemo ključeve; razmijenimo javne ključeve.
3. Tunel: `10.66.0.1/24` (njihova strana) i `10.66.0.2/24` (naš Asterisk).
4. SIP ide na `10.66.0.2:5160`, RTP na `12000–12199`.
5. Ništa nije javno izloženo.

**Varijanta 2 — javna IP + prosljeđivanje portova**

1. Mi dobijemo javnu statičku IP (ili koristimo postojeću).
2. Na ruteru: UDP **5160** i UDP **12000–12199** → naš server.
3. Oni nam daju svoje javne IP adrese → naša allowlista.
4. Kod nas se u `pjsip.conf` upišu `external_signaling_address` i `external_media_address`
   (bez toga SDP nosi privatnu IP i 3CX ne čuje zvuk).

**Varijanta 3 — VPS**

Naš gateway i Asterisk se sele na VPS sa javnom IP; 3CX ide na tu adresu. Najmanje zavisnosti od
lokalnog računara.

## 2.5 Šta NE dirati

- BH Telecom SIP trunk (nikakve izmjene).
- Postojeće inbound rute, radno vrijeme, IVR.
- Ne dodavati `9001` u red prije testa.
- Ne uključivati snimanje na 3CX strani za tu ekstenziju (mi snimamo).

## 2.6 Šta nam treba da nam pošalju (kontrolna lista)

- [ ] broj ekstenzije
- [ ] Auth ID
- [ ] lozinka
- [ ] FQDN centrale
- [ ] SIP port (5060 / 5061)
- [ ] je li TLS/SRTP obavezan
- [ ] broj reda za transfer
- [ ] njihove javne IP adrese (allowlista)
- [ ] varijanta mreže: VPN / portovi / VPS

---

# DIO 3 — KAKO DOKAZUJEMO DA RADI (matrica provjera)

| Zahtjev | Kako se dokazuje |
|---|---|
| Registracija ka 3CX | `pjsip show registrations` → `3cx … Registered`; 3CX prikazuje „SIP device online" |
| Dolazni poziv od 3CX | `core show channels concise` pokazuje kanal; log `StasisStart` |
| Zvuk u oba smjera | brojači `rtpIn`/`rtpOut` rastu; snimka ima signal na obje staze |
| Tačna cijena | uporedi izgovor sa redom u bazi (`products`) |
| Prekidanje govorom | agent utihne < 300 ms; `test-bargein.sh` |
| Transfer na čovjeka | poziv nestaje sa naše strane, pojavljuje se u 3CX call logu na broju reda |
| Narudžba zapisana | red u `orders` + prikaz u panelu |
| Rollback | `3cx-enable.sh disable` + uklanjanje rute u 3CX |

---

# DIO 4 — REDOSLIJED PUŠTANJA

1. **Dan 0:** oni prave ekstenziju `9001` (bez ruta) i šalju 9 podataka.
2. **Dan 0:** mi upisujemo u `.env`, pokrećemo `3cx-enable.sh`, provjeravamo registraciju.
3. **Dan 0:** poziv sa interne ekstenzije na `9001` — provjera zvuka, cijene, prekidanja.
4. **Dan 1:** transfer na red — zajednički test sa njihovim agentom.
5. **Dan 2–7:** noćna ruta (samo van radnog vremena), praćenje transkripata i narudžbi.
6. **Nakon odobrenja:** prva IVR opcija ili član reda.

Svaki korak ima rollback u jednoj komandi i bez dodirivanja BH Telecom trunka.
