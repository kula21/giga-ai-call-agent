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

**Status:** Faza 1 radi (160+ poziva, 8 narudžbi). Faza 2 čeka jednu ekstenziju u 3CX-u.

**OBAVEZA ZA AI AGENTA:** nakon svake izmjene koda ažuriraj [`docs/ZA-NOVI-RACUNAR.md`](docs/ZA-NOVI-RACUNAR.md) (jedini dokument za novi PC) i pushaj.

**Jedini dokument koji treba:** [docs/ZA-NOVI-RACUNAR.md](docs/ZA-NOVI-RACUNAR.md) — postavljanje na
novi računar, prenos baze, ključevi, provjere i rješenja problema.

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
├── docs\            ZA-NOVI-RACUNAR (postavljanje na novi PC)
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
