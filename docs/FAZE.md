# GIGA AI VOICE — Plan faza i status

Ažurirano: 16.12.2026. · Ovo je "jedna stranica istine": šta je gotovo, šta nije i šta je uslov za sljedeći korak.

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

### 1.2 AI glas (Gemini Live) — ⏳ ČEKA KLJUČ

| Stavka | Status |
|---|---|
| Kod za Gemini Live sesiju (audio in/out, prekidanje, alati, transkripti) | ✅ napisan, SDK `@google/genai` 1.52.0 provjeren |
| `GEMINI_API_KEY` u `.env` | ❌ **nije upisan — jedini blokator** |
| Prvi razgovor "uživo" | ⏳ |
| Prekidanje AI-ja (barge-in) na stvarnom pozivu | ⏳ |
| Latencija do prvog zvuka (cilj < 1 s) | ⏳ mjeri se na prvom pozivu |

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

1. AI se javi pozdravom u < 1 s od podizanja slušalice
2. Odgovori na "imate li bijelu komodu?" sa stvarnim proizvodom i cijenom iz kataloga
3. Odgovori na "koliko košta dostava do 30 kila?" → 15 KM
4. Prekine se kada je prekinem govorom
5. Zahtjev za zaposlenika se evidentira
6. Transkript se vidi u dashboardu sa tačnim cijenama

**Ostalo:** samo `GEMINI_API_KEY` → sve 1.6 stavke se testiraju u jednom pozivu.

---

## FAZA 2 — Integracija sa 3CX

**Uslov:** Faza 1 završena i potvrđena u realnom razgovoru.

| Korak | Šta se radi |
|---|---|
| 3CX trunk → Asterisk | novi `endpoint` + `identify` u `pjsip.conf`, kontekst `from-3cx` → `Stasis(giga-voice)` |
| AI na vlastitoj ekstenziji | 3CX prosljeđuje dolazne pozive na trunk |
| Transfer na zaposlenika | ARI `redirect` / `originate` umjesto samo evidentiranja |
| Snimanje i evidencija | ARI record + retencija, uz pravilo o pristanku |
| Test | dolazni poziv sa mobilnog → AI → transfer na čovjeka |

**Arhitektura je već spremna:** AI je zasebna Stasis aplikacija, telefonija je izolovana u `pjsip.conf`/`extensions.conf`, gateway se ne mijenja.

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

## Trenutna prepreka (jedna)

```
GEMINI_API_KEY = (prazno)
```

Bez njega: telefonija radi u ECHO režimu (AI ne govori). Sa njim: Faza 1 se zatvara u jednom razgovoru.

**Azure TTS** (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`) nije blokator za Fazu 1 — dolazi u Fazi 3 kao alternativa glasu.
