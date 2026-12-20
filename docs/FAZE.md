# GIGA AI VOICE — Plan faza i status

Ažurirano: 20.12.2026. · Ovo je "jedna stranica istine": šta je gotovo, šta nije i šta je uslov za sljedeći korak.

---

## FAZA 1 — Lokalni SIP Voice AI prototip

**Cilj:** poziv iz softphone-a na lokalni Asterisk, razgovor sa AI asistenticom na bosanskom, odgovori iz javne ponude giga.ba, transkript u dashboardu. Bez 3CX, bez BH Telecoma, bez stvarnih kupaca.

### 1.1 Telefonija — ✅ ZAVRŠENO

| Stavka | Dokaz |
|---|---|
| Asterisk 22 u WSL2, SIP UDP 5160, ARI 8090 | `bash scripts/status.sh` |
| Softphone (MicroSIP) `1001` registrovan | `pjsip show contacts` → `1001/sip:1001@127.0.0.1:...` Avail |
| Poziv softphone → Asterisk radi | stvarni pozivi u bazi: `1001`, 12,2 s i 1,5 s |
| Echo test (601) i snimak (602) | rade iz softphone-a |
| Zvuk u oba smjera kroz Asterisk | `scripts/selftest-media.sh` → ton prošao, −14,8 dBFS |
| Mirrored mreža + firewall | `scripts/fw-probe.ps1` → UDP prolazi u oba smjera |
| Gateway preuzima poziv (bridge + externalMedia) | `scripts/selftest-call.sh` → RTP in/out, `audioPut=ok` |

### 1.2 AI glas (Gemini Live) — ✅ RADI

| Stavka | Status |
|---|---|
| Kod za Gemini Live sesiju (audio in/out, prekidanje, alati, transkripti) | ✅ SDK `@google/genai` 1.52.0 |
| `GEMINI_API_KEY` u `.env` | ✅ upisan lokalno (nije u gitu) |
| Prvi razgovor "uživo" | ✅ stvarni pozivi sa 43–59 poruka i 4–8 alata |
| Model | ✅ `gemini-2.5-flash-native-audio-latest` (3.1 ne prepoznaje bosanski) |
| Latencija do prvog zvuka | ⚠️ **1,6 s** (mjereno), cilj je bio < 1 s — vidi 1.7 |
| Prekidanje AI-ja (barge-in) | ✅ implementirano (`serverContent.interrupted`), ⚠️ nije potvrđeno živim prekidanjem |
| Transkript | ✅ piše ga tekstualni model (`gemini-3.5-flash-lite`) → 6/6 tačno |
| Cijene i količine izgovorene riječima | ✅ `brojevi.ts` + polja `*_izgovor` u alatima |
| Račun radi baza, ne model | ✅ alat `izracunaj_ukupno` (model pogriješio 118,50 → 124) |

### 1.3 Znanje o proizvodima — ✅ serverski dio, ⏳ glasovni test

| Stavka | Status |
|---|---|
| Javni katalog `giga.ba/products.json` → SQLite FTS5 | ✅ 3.706 proizvoda, 279 kategorija |
| Pretraga na bosanskom (dijakritika + sinonimi) | ✅ `scripts/selftest-tools.sh` |
| Alati: pretraga, detalji, dostava, reklamacije, transfer | ✅ 6/6 provjera |
| "Nema podatka" umjesto izmišljanja | ✅ testirano (`iphone 15 pro max` → `pronadeno: 0`) |
| Isti alat kroz glasovni razgovor | ⏳ čeka 1.2 |

### 1.4 Dashboard — ✅ ZAVRŠENO

| Stavka | Status |
|---|---|
| Live Voice Test (status, aktivni poziv, nivo, prekid) | ✅ |
| Historija poziva + transkript | ✅ (transkript čeka Gemini) |
| AI konfiguracija (ime, pozdrav, prompt, glas, model) | ✅ snima u bazu |
| Baza proizvoda (pretraga, sinhronizacija, izvor podataka) | ✅ |
| Sistemski status (Asterisk/ARI/SIP/Gemini/baza/Firebase) | ✅ stvarni podaci, bez lažnih lampica |

### 1.5 Stabilnost i higijena — ✅ serverski dio, ⏳ dugi razgovor

| Stavka | Status |
|---|---|
| Zaostali media kanali se čiste pri startu i na kraju poziva | ✅ |
| Retencija transkripata (`CALL_RETENTION_DAYS`) | ✅ |
| Ponovno spajanje gateway-a na ARI | ✅ |
| Poziv od 5+ minuta bez pada | ⏳ nakon 1.2 |

### 1.6 Kriteriji za "Faza 1 završena"

Sve mora proći u jednom razgovoru iz softphone-a:

| # | Kriterij | Stanje | Dokaz |
|---|---|---|---|
| 1 | Javi se u < 1 s | ❌ **1,6 s** | `test-latency.sh` → `PRVI GLAS: 1607 ms` |
| 2 | Proizvod + cijena iz kataloga | ✅ | baza: „SPECTRA NOĆNI ORMARIĆ … je 40 KM", 13 poziva sa alatima |
| 3 | Dostava po pravilu #15 (min 10 KM, po težini, tačan iznos → operater) | ✅ pravilo upisano, ⚠️ potvrditi u živom razgovoru | `ai_rules` #15, `dostava` blok u `izracunaj_ukupno` |
| 4 | Prekine se kad je prekinem govorom | ✅ lokalna provjera nivoa (ne čeka Gemini) | `scripts/test-bargein.sh` → red 32.000 B → 0 B, 1 prekid |
| 5 | Zahtjev za zaposlenika se evidentira | ✅ | alat `prenesi_operateru`, 6/6 u `selftest-tools` |
| 6 | Transkript sa tačnim cijenama | ✅ | `test-transcript.sh` 6/6, 14 AI poruka sa cijenom u bazi |
| 7 | Poziv 5+ min bez pada | ✅ najduži stvarni 6,0 min (358 s) | baza poziva, 18.12. |
| 8 | Ponovno spajanje ako veza padne u sred razgovora | ✅ automatski, do 3 pokušaja | `ponovnoSpajanje()` u `CallSession` |
| 9 | Narudžba se ne prekida u sredini | ✅ radna verzija narudžbe na serveru | `order_drafts` + polje `sljedece_pitanje` |
| 10 | Opisno traženje proizvoda | ✅ opuštena pretraga + predlog sličnog | `test-relevance.sh` 12/12 |

**Zaključak: Faza 1 je funkcionalno završena (6 od 7), sa tri otvorene stavke → vidi 1.7.**

### 1.7 Šta još fali za "Faza 1 — čisto"

| # | Stavka | Zašto je bitna | Trud |
|---|---|---|---|
| 1 | Latencija 1,6 s vs cilj 1 s | Cilj od 1 s je nerealan sa Gemini Live (mreža + prvi zvuk modela). Predlažem da se cilj preformuliše na **< 2 s** | dogovor, ne kod |
| 2 | Barge-in u živom razgovoru | Logika je jedinično dokazana (`test-bargein.sh`); treba još potvrda kroz MicroSIP | 2 min razgovora |
| 3 | Dostava u živom razgovoru | Pravilo #15 je novo; treba čuti kako zvuči u pozivu | 5 min razgovora |

| 5 | Auto-osvježavanje kataloga | `GIGA_CATALOG_REFRESH_MINUTES=0` — cijene mogu ostarjeti | 30 min koda |
| 6 | Brojač potrošnje Gemini-ja | Nema uvida u minute/trošak po pozivu | 1 h koda |
| 7 | Snimanje poziva | `AUDIO_RECORD_CALLS=0` — nema dokaza za reklamacije | 15 min |
| 8 | Web phone u browseru | Odustalo se (SIP → browser nije pouzdan); testira se MicroSIP-om | odluka |

---

## FAZA 2 — Integracija sa 3CX

**Uslov:** Faza 1 potvrđena u živom razgovoru.

**Stvarna postavka Giga.ba (20.12.2026):**

```
kupac -> BH Telecom SIP trunk -> 3CX centrala -> red/IVR -> agent u browseru (3CX Web Client)
```

BH Telecom trunk se NE dira. AI se pridružuje 3CX-u kao jos jedan agent.

### Koraci

| # | Korak | Ko | Stanje |
|---|---|---|---|
| 1 | 3CX admin napravi ekstenziju za AI (Generic SIP Phone, npr. 9001) i posalje: broj, Auth ID, lozinku, FQDN, SIP port, da li je TLS/SRTP obavezan | njihov IT | ⏳ ceka |
| 2 | 3CX admin posalje broj reda u koji AI prebacuje poziv | njihov IT | ⏳ ceka |
| 3 | Dogovor gdje se AI javlja: van radnog vremena (C), prva linija (A) ili red (B) | Giga.ba | ⏳ odluka |
| 4 | `asterisk/pjsip.conf`: endpoint/aor/auth + `register` na 3CX; kontekst `from-3cx` -> `Stasis(giga-voice)` | mi | ~20 min |
| 5 | Mreza: VPN (preporuceno) ili port forward UDP 5160 + RTP 12000-12199 | mi + njihov IT | 15-60 min |
| 6 | Transfer na covjeka: ARI `originate` na broj reda (3CX dalje radi svoj posao) | mi | 1-2 h |
| 7 | Testni poziv direktno na ekstenziju AI-ja | mi | 10 min |
| 8 | Test transfera: "zelim covjeka" -> red call centra | mi | 10 min |
| 9 | Puštanje u rutu (off-hours ili IVR prva opcija) | Giga.ba | dogovor |

**Arhitektura je spremna:** AI je zasebna Stasis aplikacija, telefonija je izolovana u
`pjsip.conf`/`extensions.conf`, gateway se ne mijenja.

Detaljan checklist i tekst za email administratoru: [`docs/3CX-PRISTUP.md`](3CX-PRISTUP.md).

---

## FAZA 3 — Poslovna inteligencija

**Uslov:** Faza 2 stabilna u produkciji (ili paralelno, ako ne dira 3CX).

| Funkcija | Kako |
|---|---|
| Šira baza znanja | sve javne stranice (dostava, plaćanje, reklamacije) u `data/knowledge.json` + tabela u bazi |
| Napredna pretraga ponuda | atributi varijanti, dimenzije, filtriranje po kategoriji/cijeni |
| Reklamacije i zahtjevi | alat koji otvara zahtjev u odobrenom sistemu (uz potvrdu kupca) |
| Prepoznavanje namjere | poziv/poruka/kupovina/reklamacija → različiti tokovi |
| Nadogradnja modela/glasa | Azure TTS kao alternativa (`TTS_ENGINE=azure`) ako Gemini glas ne zadovolji |

---

## FAZA 4 — Produkcija

**Uslov:** Faze 2–3 dogovorene sa Giga.ba.

| Tema | Plan |
|---|---|
| Server i servisi | Linux host, Asterisk kao servis, gateway pod systemd/PM2, TLS za dashboard |
| Više paralelnih poziva | `maxConcurrent`, proširen RTP opseg, praćenje CPU-a |
| Sigurnost | ARI samo lokalno, autentikacija dashboarda, SIP allowlista, tajne u secret manageru |
| Podaci | SQLite → PostgreSQL (ili Firebase — **novi projekat**, odvojen od Recello-a) |
| Monitoring i troškovi | metrike po pozivu (trajanje, latencija, broj alata), dnevni limit Gemini potrošnje |
| Kvalitet | "golden" skup pitanja + očekivani odgovori iz kataloga; A/B glasova |

---

## Trenutno stanje (20.12.2026)

```
GEMINI_API_KEY            = radi (HTTP 200, prvi glas ~1,7 s)
promptVersion             = 43
pravila (ai_rules)        = 13 aktivnih
katalog                   = 3706 proizvoda, sinhronizovan sa giga.ba
poziva u bazi             = 160 (najduži 490 s bez pada)
narudžbi                  = 8
provjere                  = test-relevance 12/12, test-order 4/4, test-bargein ✓, verify.sh 11/0
pokrivenost kataloga      = ~97% (gateway/src/cli/_coverage.ts)
dashboard                 = port 3007, lozinka 8730
Firebase                  = ISKLJUČEN (FIREBASE_ENABLED=0) — nije uslov za Fazu 1
```

### Faza 1 — šta je ostalo

| # | Stavka | Trud |
|---|---|---|
| 1 | Živi poziv 5+ min: potvrditi barge-in, dostavu i prodajna pravila | razgovor |
| 2 | Auto-osvježavanje kataloga | ✅ uključeno, svakih 60 min (`GIGA_CATALOG_REFRESH_MINUTES=60`) |
| 3 | Snimanje poziva | ✅ uključeno (`AUDIO_RECORD_CALLS=1`) — dva fajla po pozivu: `-in.wav` (kupac) i `-out.wav` (AI) u `.runtime/recordings/` |
| 4 | Brojač Gemini potrošnje | ✅ `/api/status` → `potrosnja` + kartica „Potrošnja (30 dana)" u dashboardu |
| 5 | Odluka o cilju latencije: 1 s → 2 s | dogovor |

## Redoslijed faza

```
Faza 1  lokalni prototip (Asterisk + Gemini + katalog + narudžbe)   ~ gotovo
   |
Faza 2  3CX integracija (trunk, transfer na čovjeka, snimanje)
   |
Faza 3  poslovna inteligencija (baza znanja, reklamacije, Azure TTS)
   |
Faza 4  produkcija (Linux server, više poziva, PostgreSQL, monitoring)
```

**Firebase** dolazi tek u Fazi 4, i to samo ako se traži umjesto PostgreSQL-a. Za Fazu 1 nije potreban.
