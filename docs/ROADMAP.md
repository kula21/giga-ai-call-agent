# GIGA AI VOICE — Plan faza 2–4

Faza 1 (ovaj projekat) je **završena u obimu lokalnog prototipa**: softphone → Asterisk 22
→ gateway → Gemini Live → glas → transkript u dashboardu, sa javnim giga.ba katalogom.

Ovaj dokument opisuje šta se dodaje kasnije i **zašto arhitektura to već podržava**.
Ništa od ovoga nije implementirano i ništa se ne dira na postojećoj Giga infrastrukturi.

---

## Faza 2 — Integracija sa 3CX

**Cilj:** AI dobija vlastitu ekstenziju na postojećoj 3CX centrali; dolazni pozivi mogu ići
na AI; AI prebacuje poziv zaposleniku.

| Korak | Šta se mijenja | Zašto je lako |
|---|---|---|
| 3CX → Asterisk kao SIP trunk | `asterisk/pjsip.conf`: novi `endpoint` + `identify` za 3CX IP, `extensions.conf`: kontekst `from-3cx` → `Stasis(giga-voice,main)` | AI je već zasebna Stasis aplikacija; dialplan je odvojen od gateway koda |
| AI ekstenzija na 3CX | 3CX "Call Control API" / SIP ekstenzija koja pokazuje na naš trunk | nema promjene u gateway-u |
| Transfer na zaposlenika | Gateway: ARI `POST /channels/{id}/redirect` ili `bridges` + `originate` na zaposlenikovu ekstenziju | `CallManager` već drži `bridgeId` i `channelId` po pozivu |
| Prepoznavanje namjere za transfer | alat `prebaci_na_zaposlenika` već postoji i samo bilježi zahtjev — u Fazi 2 izvršava transfer | jedan `case` u `gemini/tools.ts` + ARI poziv |

**Sigurnosna pravila:** 3CX kredencijali u `.env`, trunk ograničen na IP centrale, nikakav
pristup GigaHub-u.

---

## Faza 3 — Poslovna inteligencija

| Funkcija | Kako |
|---|---|
| Napredna pretraga kataloga | `products/` modul → dodati `collections.json`, atribute varijanti, filtriranje po dimenzijama; FTS5 već radi sa prefiksima i dijakritikom |
| Baza znanja | `data/knowledge.json` → tabela `knowledge` u SQLite sa istim `source_url`/`fetched_at` obrascima; alati `info_*` postaju pretraga |
| Dostava i rokovi | proširiti `knowledge` na sve javne stranice (dostava, reklamacije, plaćanje) + zona dostave |
| Reklamacije i zahtjevi | novi alat `otvori_zahtjev` koji piše u lokalnu tabelu (kasnije u odobreni poslovni sistem) uz obaveznu potvrdu |
| Dozvoljeni poslovni alati | svaki novi alat = jedna deklaracija u `TOOL_DECLARATIONS` + `case` u `executeTool`; audiosloj se ne dira |

---

## Faza 4 — Produkcijski sistem

| Tema | Plan |
|---|---|
| Server | Linux host (ne WSL), Asterisk kao servis, gateway pod `systemd`/PM2, reverse proxy + TLS za dashboard |
| Više paralelnih poziva | `CallManager` je per-call izolovan; podići `maxConcurrent`, proširiti RTP opseg, pratiti CPU (resampling je linearan po pozivu) |
| Sigurnost | ARI samo na localhostu, dashboard iza autentikacije, SIP trunk sa IP allowlistom, tajne u secret manageru |
| Evidencija poziva | SQLite → PostgreSQL (repozitorij u `store/` je jedina dodirna tačka) ili Firebase ako se traži |
| Snimanje razgovora | ARI `POST /channels/{id}/record` + retencija i pristanak sagovornika (obaveza po Zakonu o zaštiti ličnih podataka) |
| Monitoring | `/api/status` već daje sve komponente; dodati Prometheus metriku (trajanje poziva, RTP gubici, Gemini latencija, broj alata) i alerting |
| Kontrola troškova API-ja | mjeri trajanje Gemini sesije po pozivu (već imamo `turns`, `tool_calls`, trajanje), limiti po pozivu i dnevni budžet |
| Kvalitet | A/B glasova i promptova, "golden" skup pitanja sa očekivanim odgovorima iz kataloga |
| Rukovanje greškama | fallback na "prebaci na zaposlenika" kada Gemini padne; već postoji `error` status i transkript |

---

## Šta se namjerno NE radi u Fazi 1

* Nema veze sa Giga 3CX, BH Telecom SIP trunkom, GigaHub-om ni internim bazama.
* Nema stvarnih telefonskih brojeva, narudžbi, ni poruka kupcima.
* Nema pisanja u bilo koji Giga sistem — sve je lokalna kopija javnih podataka.
