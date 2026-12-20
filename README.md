# GIGA AI VOICE — Faza 1 (lokalni SIP Voice AI)

AI telefonska asistentica za **Giga.ba**: softphone (Linphone/Zoiper) → **stvarni SIP poziv**
→ lokalni **Asterisk 22** → **Node.js gateway** → **Google Gemini Live** (audio u realnom
vremenu, bosanski jezik) → glas nazad u poziv → **transkript u dashboardu**.

Sve je lokalno i izolovano: nema 3CX-a, BH Telecom trunka, GigaHub-a, internih baza ni
stvarnih podataka kupaca. Jedini vanjski izvor podataka je **javna stranica giga.ba**.

---

## Brzi start

```bash
# 1) WSL2 terminal (Ubuntu)
cd /mnt/e/giga-ai-voice
bash scripts/dev.sh                 # Asterisk (5160/8090) + gateway (4001)

# 2) Windows terminal
cd E:\giga-ai-voice\dashboard
npm run dev                         # dashboard na http://127.0.0.1:3007

# 3) Softphone (Linphone/Zoiper)
#    server 127.0.0.1 (ili WSL IP), port 5160 UDP, korisnik 1001, lozinka giga-dev-1001
#    pozovi 600  → razgovaraj sa AI asistenticom
```

**Status faza:** Faza 1 = telefonija ✅, AI glas ⏳ (čeka `GEMINI_API_KEY`) — vidi [docs/FAZE.md](docs/FAZE.md)

Detalji, dijagnostika i rješenja problema: **[docs/RUNBOOK.md](docs/RUNBOOK.md)** ·
Arhitektura: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** ·
Faze 2–4: **[docs/ROADMAP.md](docs/ROADMAP.md)**

---

## Integracija sa 3CX

Detaljan checklist šta treba od vlasnika 3CX (koji nije naš): [`docs/3CX-PRISTUP.md`](docs/3CX-PRISTUP.md).

- [`docs/TEHNICKI-DETALJI.md`](docs/TEHNICKI-DETALJI.md) — SIP/RTP/Asterisk/gateway do detalja + tačne 3CX akcije
- [`docs/STA-JE-OVO.md`](docs/STA-JE-OVO.md) — objašnjenje na bosanskom, običnim jezikom (početak ovdje)
- [`docs/3CX-TEHNICKI-BRIEF.md`](docs/3CX-TEHNICKI-BRIEF.md) — tehnički brief za programera/3CX admina (arhitektura, zahtjevi, test)
- [`docs/RAZGOVOR-S-DIREKTOROM.md`](docs/RAZGOVOR-S-DIREKTOROM.md) — tačan scenario razgovora sa direktorom i sa 3CX timom
- [`docs/IT-ZAHTJEV-3CX.md`](docs/IT-ZAHTJEV-3CX.md) — tehnički zahtjev koji se predaje 3CX administratoru
- [`artifacts/uprava/ai-call-agent-sazetak.html`](artifacts/uprava/ai-call-agent-sazetak.html) — jednostranica za štampu

## Šta trenutno treba dostaviti

| Šta | Zašto | Gdje |
|---|---|---|
| **`GEMINI_API_KEY`** | Bez njega pozivi rade u ECHO režimu (bez AI glasa) | `.env` |
| `GEMINI_LIVE_MODEL` (ako se promijeni naziv modela) | Gemini Live modeli se mijenjaju | `.env` ili dashboard |
| Firebase konfiguracija | **nije potrebna** u Fazi 1 (koristi se lokalni SQLite) | — |

---

## Kako radi (kratko)

```
Linphone ──SIP/UDP 5160──► Asterisk 22 (WSL2)
                             │  ARI (REST + WS)  127.0.0.1:8090
                             │  externalMedia (RTP, ulaw)
                             ▼
                    GIGA AI VOICE GATEWAY (Node 22)
                     ├─ audio: RTP ↔ PCM16, resampling 8k↔16k↔24k, G.711
                     ├─ gemini: Live sesija + function calling
                     ├─ products: javni giga.ba katalog (SQLite FTS5)
                     └─ http: REST + WebSocket za dashboard
                             ▼
                    Gemini Live API  ──►  glas nazad u poziv
```

Ključne tehničke odluke (i zašto):

* **ARI + `externalMedia`** — Asterisk nam daje dekodirani audio; SIP i Gemini WebSocket ne
  mogu direktno razgovarati, pa gateway posreduje i kontroliše poziv (answer/bridge/hangup).
* **G.711 µ-law (PCMU, PT 0)** — statički RTP payload type, nema nagađanja dinamičkog PT-a;
  provjereno kroz Asterisk u oba smjera (`bash scripts/selftest-media.sh`).
* **Resampling u gateway-u** (×2 i ÷3, integer omjeri) — bez `ffmpeg` procesa po pozivu.
* **Izlazni audio se tempo-uje na 20 ms** — model generiše brže od realnog vremena; bez
  pacinga bi Asterisk dobijao burst. Barge-in prazni red odmah (≤ 100 ms).
* **SQLite (`node:sqlite`)**, bez native modula i bez oblaka; prelazak na Firebase/Postgres
  je zamjena jednog modula (`gateway/src/store/db.ts`).
* **Podaci o proizvodima** isključivo sa javnog `https://giga.ba/products.json` (Shopify
  storefront, dozvoljeno `robots.txt`-om), sa `source_url` i `fetched_at` za svaki zapis.
  AI ne smije izmišljati cijene — alat vraća samo ono što postoji u katalogu.

---

## Struktura

```
E:\giga-ai-voice\
├── asterisk\        Asterisk konfiguracija (5160 SIP, 8090 ARI, dialplan 600 = AI)
├── gateway\         Node.js AI Voice gateway (TypeScript, bez build koraka)
│   └── src\{ari,audio,gemini,calls,products,store,http,config,util,cli}
├── dashboard\       Next.js 16 + React + TypeScript + Tailwind
├── scripts\         start/stop, self-testovi, sync kataloga, WSL mreža
├── data\            SQLite baza + provjereni javni podaci (knowledge.json)
├── docs\            ARCHITECTURE · RUNBOOK · ROADMAP
└── .env.example     sve varijable, bez tajni
```

---

## Provjere koje postoje

| Komanda | Šta dokazuje |
|---|---|
| `bash scripts/status.sh` | Asterisk, gateway, SIP ekstenzije, katalog, Gemini status |
| `bash scripts/selftest-media.sh` | audio prolazi kroz Asterisk u oba smjera (bez softphone-a) |
| `bash scripts/selftest-call.sh` | gateway preuzima poziv, pravi bridge i razmjenjuje RTP |
| `bash scripts/selftest-tools.sh` | AI dobija tačne podatke iz kataloga (i „nema“ kad nema) |
| `bash scripts/sync-catalog.sh` | javni katalog se preuzima i indeksira |
| dashboard → *Test Gemini konekcije* | Gemini ključ i model stvarno rade (ne tvrdi unaprijed) |

---

## Sigurnost i privatnost

* Tajne samo u `.env`; dashboard nikad ne dobija ključeve (samo `configured: true/false`).
* ARI i SIP slušaju lokalno; softphone kredencijali su očigledno dev vrijednosti.
* Transkripti ostaju lokalno; `CALL_RETENTION_DAYS` briše stare testne pozive.
* Katalog se preuzima sekvencijalno, sa pauzom i identifikujućim User-Agent-om.
* Nikakav pristup GigaHub-u, 3CX-u, BH Telecomu, narudžbama ni ličnim podacima kupaca.

## Za AI agenta na novom računaru

Ako postavljaš projekat na novi PC uz pomoć AI agenta, daj mu fajl
[`docs/ZA-NOVI-RACUNAR.md`](docs/ZA-NOVI-RACUNAR.md) — tu su svi koraci, koje ključeve traži od tebe
i šta znače poznate greške.
