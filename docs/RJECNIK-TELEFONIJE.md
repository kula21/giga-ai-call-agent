# Telefonija objašnjena programeru

Cilj: da razumiješ svaki pojam iz ovog projekta, bez predznanja o telefoniji. Gdje god je moguće,
pojam je upoređen sa stvarima koje programer već zna.

---

## 1. Velika slika — ista arhitektura kao web aplikacija

| Web svijet | Telefonija | Šta radi |
|---|---|---|
| HTTP | **SIP** | dogovor o pozivu („hoću vezu", „prihvatam", „prekidam") |
| JSON body u requestu | **SDP** | opis zvuka: koji kodek, koja IP, koji port |
| WebSocket stream / SSE | **RTP** | sam zvuk, u malim paketima tokom razgovora |
| nginx / reverse proxy | **Asterisk** | prima pozive, usmjerava ih, drži veze |
| REST API + webhook | **ARI** | naš program upravlja Asteriskom i dobija evente |
| Node/Express backend | **gateway** | naša aplikacija: obrada zvuka, AI, logika |
| PostgreSQL | **SQLite** | baza (katalog, pozivi, narudžbe) |
| Elasticsearch | **FTS5** | indeks za tekstualnu pretragu kataloga |
| Next.js app | **dashboard** | panel za uvid |
| ffmpeg | **resampling + FIR** | pretvaranje audio formata |
| Slack/Discord bot sa streamingom | **Gemini Live** | servis koji prima audio i vraća audio |

---

## 2. Pojam po pojam

### SIP (Session Initiation Protocol)

Protokol za **dogovor** o pozivu. Kao HTTP, ali sa stanjem i sa tri glavne poruke:

| SIP poruka | Kao u webu | Znači |
|---|---|---|
| `INVITE` | `POST /call` | „hoću da razgovaramo" |
| `200 OK` | `201 Created` | „prihvatam" |
| `ACK` | potvrda | „dobio sam tvoj odgovor" |
| `BYE` | `DELETE /call` | „prekidam" |
| `REGISTER` | `PUT /session` | „ja sam dostupan na ovoj adresi" |

Adresa izgleda kao email: `sip:9001@giga.3cx.hr`. Iza svake adrese stoji IP i port.

### SDP (Session Description Protocol)

Tekst koji putuje **unutar** SIP poruke i opisuje zvuk:

```
m=audio 12004 RTP/AVP 0        <- port 12004, kodek 0 = G.711 µ-law
c=IN IP4 192.168.1.9           <- na kojoj IP adresi slušam zvuk
a=rtpmap:0 PCMU/8000           <- kodek PCMU, 8000 uzoraka u sekundi
```

Ovo je razlog zašto NAT pravi probleme: ako u `c=` piše privatna IP (192.168…), druga strana ne
može poslati zvuk. Zato postoji `external_media_address` — da se u SDP upiše javna adresa.

### RTP (Real-time Transport Protocol)

Protokol za **sam zvuk**. To je UDP stream malih paketa:

- svaki paket nosi **20 ms** zvuka,
- 8.000 uzoraka/s × 20 ms = **160 uzoraka**,
- G.711 µ-law koristi 1 bajt po uzorku → **160 bajtova** po paketu,
- 50 paketa u sekundi po smjeru.

Zaglavlje nosi `sequence number` (redni broj) i `timestamp` — po njima se paketi slažu i otkriva
kašnjenje. Zato je RTP preko UDP-a: brzina je važnija od garancije dostave.

### Kodek, G.711 µ-law, 8 kHz

Kodek je način pretvaranja zvuka u bajtove.

| Kodek | Bitrate | Kvalitet | Gdje se koristi |
|---|---|---|---|
| G.711 µ-law (PCMU) | 64 kbit/s | telefonski | klasična telefonija, 3CX, BH trunk |
| G.711 a-law (PCMA) | 64 kbit/s | isto (Evropa) | alternativa |
| Opus | 6–40 kbit/s | bolji | WebRTC u browseru |

8 kHz znači 8.000 uzoraka u sekundi — dovoljno za govor (ljudi čuju do ~4 kHz). Moderni AI modeli
traže 16 kHz (ulaz) i vraćaju 24 kHz (izlaz), zato radimo **resampling**.

µ-law je logaritamska kompresija 16-bitnog uzorka u 8 bita: tihi dijelovi dobiju više preciznosti.

### Asterisk (PBX)

**Softverska telefonska centrala.** Kao nginx za pozive: prima SIP, drži RTP, usmjerava po pravilima,
snima, prebacuje. Radi kao servis na Linuxu.

Naše podešavanje:

| Fajl | Šta drži |
|---|---|
| `pjsip.conf` | transporti (portovi), ekstenzije, registracije, autentikacija |
| `extensions.conf` | „dialplan" — šta se dešava kad neko pozove broj |
| `rtp.conf` | opseg portova za zvuk (12000–12199) |
| `ari.conf`, `http.conf` | ARI API na portu 8090 |

**Pojmovi u `pjsip.conf`:**

| Pojam | Znači | Web analogija |
|---|---|---|
| `transport` | na kojoj IP i portu slušamo SIP | `listen 443` |
| `endpoint` | jedna „stranka" koja može zvati/biti zvana | route handler |
| `aor` (address of record) | gdje ta stranka trenutno jeste (IP:port) | DNS zapis |
| `auth` | korisničko ime i lozinka | Basic auth |
| `registration` | mi se prijavljujemo njima (kao klijent) | outbound webhook registracija |
| `identify` | prepoznaj ih po IP adresi | IP allowlista |
| `direct_media=no` | zvuk ide kroz nas, ne direktno | obavezan proxy |

### Dialplan, kontekst, ekstenzija, Stasis

`extensions.conf` je **routing tabela**:

```
[local-phones]                     <- "kontekst" (kao namespace/ruter grupa)
exten => 600,1,Stasis(giga-voice,main)
```

- `[local-phones]` — kontekst: skup pravila za pozive koji dolaze sa internih telefona.
- `600` — broj (ekstenzija) koji se poziva.
- `Stasis(giga-voice,main)` — predaj poziv **našem programu**.

**Stasis** je Asteriskov način da aplikacija preuzme kontrolu nad pozivom (kao „middleware hook").
Kad se izvrši `Stasis`, poziv izlazi iz dialplana i dalje njime upravlja **naš kod**.

### ARI (Asterisk REST Interface)

HTTP REST API + WebSocket event stream. To je naš „upravljački kanal":

| ARI poziv | Šta radi |
|---|---|
| `GET /ari/channels` | lista aktivnih poziva |
| `POST /ari/channels/{id}/answer` | javi se |
| `POST /ari/channels/{id}/externalMedia` | otvori audio kanal prema nama |
| `POST /ari/bridges` + `addChannel` | spoji dva kanala |
| `POST /ari/channels/{id}/redirect` | prebaci poziv na drugi broj (transfer) |
| `WS /ari/events` | eventi: `StasisStart`, `ChannelDestroyed`, … |

### externalMedia i UnicastRTP

Kad poziv uđe, zvuk inače ide između dva telefona. Nama treba zvuk **u našem procesu**.
`externalMedia` napravi „virtuelni kanal" i Asterisk nam šalje/od nas prima RTP direktno na UDP port.

```
poziv (3CX) <--RTP--> Asterisk <--RTP (UnicastRTP)--> Gateway
```

Zato u gateway-u postoje `rtpIn`/`rtpOut` brojači: to su primljeni/poslani RTP paketi.

### 3CX, trunk, ekstenzija, red

- **3CX** — centrala koju firma koristi (softver, hostovan kod njih). U njoj agenti call centra rade
  kroz **browser** (WebRTC).
- **Trunk** — „linija" prema operateru. Kod nas: **BH Telecom SIP trunk**. To je kao upstream provider
  za internet — ne diramo ga.
- **Ekstenzija** — jedan telefonski broj unutar centrale, npr. `9001`. To je kao korisnički nalog:
  ima broj, korisničko ime (Auth ID) i lozinku.
- **Red / ring grupa** — grupa ekstenzija koje zvone zajedno; poziv ide prvom slobodnom. Broj reda
  (npr. `800`) je „adresa" na koju agent prebacuje poziv kad kupac traži čovjeka.

### Gateway (naš program)

To je **naš backend**. Node + TypeScript, sluša na portu 4001. Radi tri stvari:

1. **Audio posao:** prima RTP od Asteriska, pretvara zvuk u format koji AI razumije, vraća odgovor
   nazad u RTP.
2. **AI posao:** drži sesiju sa Gemini Live, šalje/nabavlja audio, izvršava alate koje model traži.
3. **Poslovni posao:** pretraga kataloga, obračun popusta, narudžbe, pravila, transkripti, snimke.

Ključni dio je `CallSession` — jedna instanca po pozivu. To je kao „request handler", ali traje
minutama i ima dva toka podataka (ulaz i izlaz) umjesto jednog requesta.

### Resampling i FIR

AI modeli ne rade na 8 kHz:

```
dolaz:  8 kHz → 16 kHz  (prije slanja Gemini-u)
odlaz: 24 kHz → 8 kHz   (prije slanja u RTP)
```

Resampling je kao skaliranje slike: mijenjaš broj uzoraka. **FIR filter** je „anti-alias" korak da
se pri promjeni ne stvori šum (kao `image-rendering: smooth` umjesto nearest neighbor). Mjereno:
izlazni šum manji 81 %, ulazni artefakti manji 99 %, prepoznavanje govora bolje (5/9 → 8/9).

### Barge-in (prekidanje)

Kupac upadne u riječ dok agent govori. Radi se **lokalno**, bez čekanja AI servisa:

1. mjerimo nivo ulaznog zvuka (dBFS),
2. ako je > −30 dBFS duže od 180 ms i agent govori → prekid,
3. ispraznimo red izlaznog zvuka (sa fade-out 25 ms da ne pukne),
4. javimo modelu da je prekinut.

### Gemini Live

Servis koji prima **audio** i vraća **audio**, preko WebSocket-a. Nije klasičan „tekst pa TTS":
model generiše govor direktno („native audio"). Mi mu šaljemo PCM 16 kHz, on vraća PCM 24 kHz, plus
tekst transkripta i zahtjeve za alatima.

**Alati (function calling):** model ne pretražuje bazu sam. On kaže „pozovi `pretrazi_proizvode`
sa upitom X"; naš server izvrši pretragu i vrati pripremljene podatke. Zato model ne može izmisliti
cijenu — nema odakle.

### SQLite i FTS5

- **SQLite** — baza u jednom fajlu, bez servera. Kao PostgreSQL, ali biblioteka.
- **FTS5** — full-text indeks unutar SQLite-a: brza pretraga po riječima, kao mali Elasticsearch.

Zašto ne `/mnt/e` (Windows disk): WSL piše preko 9p protokola i SQLite se **strukturno kvari**
(`database disk image is malformed`). Zato je baza na Linux disku.

### Dashboard (Next.js 15)

Panel na portu 3007: status sistema, lista poziva, transkript po pozivu, narudžbe (promjena statusa),
pregled kataloga, uređivanje pravila. API ide preko istog domena (`/api/gw/*` → gateway 4001), pa
nema CORS-a.

### WSL2

Linux okruženje unutar Windowsa. Asterisk i gateway rade tamo; Windows računar mora biti uključen.
`networkingMode=mirrored` u `.wslconfig` je potreban da mreža između Windowsa i WSL-a radi
normalno (softphone ↔ Asterisk).

---

## 3. Kako se sve to uklopi u jedan poziv

| Korak | Šta se tehnički dešava | Web analogija |
|---|---|---|
| 1 | 3CX pošalje `INVITE` na Asterisk | klijent zove `POST /call` |
| 2 | Asterisk odgovori `200 OK` + SDP | server vrati `201` + opis formata |
| 3 | RTP paketi krenu u oba smjera | WebSocket stream otvoren |
| 4 | Dialplan izvrši `Stasis(giga-voice)` | middleware proslijedi našem handleru |
| 5 | Gateway otvori `externalMedia` | handler se priključi na stream |
| 6 | Gateway dekodira µ-law → PCM → 16 kHz | parsiranje ulaznog formata |
| 7 | Gemini prima audio, vraća audio + tekst | AI servis odgovara na stream |
| 8 | Model traži alat → server izvrši → vrati rezultat | poziv baze/DB unutar handlera |
| 9 | Gateway pakuje audio u 20 ms frejmove → RTP | slanje chunkova klijentu |
| 10 | Kupac prekine → gasimo red, `interrupt()` | abort/kancelacija streama |
| 11 | Transfer: ARI `redirect` na `800` | `POST /forward` |

---

## 4. Šta je „naš kod", a šta gotov alat

| Gotov alat | Mi smo napisali |
|---|---|
| Asterisk (centrala) | dialplan, pjsip konfiguraciju, ARI klijent |
| Gemini Live (AI) | sesiju, obradu audio, alate, prompt, zaštite |
| SQLite (baza) | šemu, indekse, pretragu, narudžbe, migracije |
| Next.js (framework) | sve stranice i API proxy |
| 3CX (njihova centrala) | ništa — samo se prijavljujemo kao ekstenzija |

---

## 5. Mini rječnik

| Pojam | Jedna rečenica |
|---|---|
| SIP | dogovor o pozivu (kao HTTP za telefone) |
| SDP | opis zvuka unutar SIP poruke |
| RTP | sam zvuk, 160 bajtova svakih 20 ms |
| G.711 µ-law | standardni telefonski kodek, 8 kHz, 64 kbit/s |
| PBX | telefonska centrala (Asterisk, 3CX) |
| trunk | linija prema operateru (BH Telecom) |
| ekstenzija | broj u centrali sa korisničkim imenom i lozinkom |
| red / ring grupa | grupa brojeva koje zvone zajedno |
| ARI | REST + WebSocket preko kojeg program upravlja Asteriskom |
| externalMedia | kanal kojim Asterisk šalje zvuk našem programu |
| Stasis | predaja poziva našem programu |
| barge-in | prekidanje agenta govorom |
| resampling | promjena broja uzoraka zvuka (8k ↔ 16k ↔ 24k) |
| FTS5 | full-text indeks u SQLite-u |
| WSL2 | Linux unutar Windowsa |
