# AI CALL AGENT — sažetak za upravu

Ažurirano: 20.12.2026.

---

## 1. Šta je napravljeno (jedna rečenica)

Telefonski AI agent koji se javlja na pozive kupaca, razgovara bosanskim jezikom, izgovara
stvarne cijene i stanje iz ponude **giga.ba**, vodi narudžbu i prebacuje kupca na čovjeka kad treba.

---

## 2. Dokazi iz stvarnog rada (ne demo)

| Pokazatelj | Vrijednost |
|---|---|
| Poziva obrađeno | **160** |
| Najduži razgovor bez pada | **8 min 12 s** |
| Zapisane narudžbe | **8** (ime, prezime, telefon, adresa, poštanski broj, artikli) |
| Proizvoda u katalogu | **3.706**, automatski se osvježava svakih 60 min |
| Cijena i stanje | uvijek iz baze, agent ne izmišlja |
| Test pokrivenosti pretrage | **~97 %** (mjereno na uzorku proizvoda iz kataloga) |
| Prepoznavanje govora (test) | **6 / 6** rečenica tačno |
| Vrijeme do prvog glasa | **1,7–2,1 s** |
| Kontrolne provjere | 11 / 11 prolazi prije svakog poziva |

---

## 3. Šta agent zna (poslovno)

- **Prodaje**: predlaže 2–3 modela, pita šta kupcu treba, nudi dodatke, koristi popust kao motiv.
- **Cijene i dostupnost**: čita tačno kako piše u bazi; nikad ne izmišlja naziv, boju ni cijenu.
- **Količinski popust**: 2–4 komada 5 %, 5–9 komada 7 %, 10 i više 10 %.
- **Narudžba**: ime → prezime → telefon → adresa → poštanski broj; ne pita dva puta isto.
- **Dostava**: minimalno 10 KM, obračun po težini; tačan iznos potvrđuje operater.
- **Preusmjeravanje**: kad kupac traži čovjeka ili agent ne može pomoći — poziv ide zaposleniku.
- **Nikad ne prekida razgovor prvi**: uvijek pita „Možemo li Vam još nešto pomoći?"
- **Prekidanje govorom**: ako kupac upadne u riječ, agent odmah utihne.
- **Razumije nespretan govor**: „kodu", „codul", „chado", „ono za spavanje" — pronalazi pravi artikal ili pita.

---

## 4. Šta nama treba od firme (3CX) — 5 podataka

| # | Podatak | Primjer |
|---|---|---|
| 1 | Broj nove ekstenzije za AI (tip: **Generic SIP Phone**) | `9001` |
| 2 | Auth ID i lozinka te ekstenzije | `9001` / (lozinka) |
| 3 | FQDN centrale i SIP port | `giga.3cx.hr` / `5060` |
| 4 | Broj reda (ring grupe) u koji AI prebacuje poziv | `800` |
| 5 | Gdje se AI javlja: van radnog vremena / prva IVR opcija / član reda | odluka |

**Ne treba nam:** admin pristup 3CX-u, lozinke drugih ekstenzija, pristup snimcima, izmjena BH Telecom trunka.

---

## 5. Kako testirati bez ikakvog rizika za call centar

Test se radi **na ekstenziji koja nije u niti jednoj ruti** — pravi pozivi kupaca ne prolaze kroz AI
dok to sami ne uključimo.

| Korak | Šta se radi | Rizik za kupce |
|---|---|---|
| 1 | Ekstenzija `9001` postoji u 3CX-u, ali nije povezana ni sa jednom rutom | **nema** |
| 2 | Testni poziv **sa interne ekstenzije na 9001** (npr. iz browsera ili mobilnog agenta) | **nema** |
| 3 | Provjera: zvuk u oba smjera, cijena iz kataloga, prekidanje govorom | **nema** |
| 4 | Test transfera: „želim razgovarati s čovjekom" → poziv ide u red call centra | **nema** |
| 5 | Tek poslije odobrenja: noćna ruta (van radnog vremena) | samo noćni pozivi |
| 6 | Tek poslije toga: IVR prva opcija na glavnom broju | svi pozivi |

**Sigurnosna mreža:** ako nešto ne radi, dovoljno je u 3CX-u ukloniti rutu — pozivi se vraćaju
ljudima u roku od minute. BH Telecom trunk se ne dira nikada.

---

## 6. Šta je potrebno tehnički (naša strana) i koliko traje

| Korak | Vrijeme |
|---|---|
| Upis podataka u `.env` + pokretanje `scripts/3cx-enable.sh` | 5 min |
| Provjera registracije u 3CX-u | 5 min |
| Mreža: VPN (preporučeno) ili prosljeđivanje portova UDP 5160 + 12000–12199 | 15–60 min |
| Testni poziv i transfer | 30 min |
| **Ukupno do prvog 3CX poziva** | **~1 sat** |

---

## 7. Šta dobijamo (poslovni efekat)

- Call centar dobija **samo kupce koji stvarno žele razgovarati s čovjekom**.
- **Noć i vikend** više ne propadaju — agent radi 24/7.
- Svaki poziv ima **transkript i zapisanu narudžbu** — nema „izgubljenih" poziva.
- Cijene i stanje su **uvijek iz baze**, bez greške „provjerit ću pa se javim".
- Snimke poziva imamo za reklamacije (dvije staze: kupac + agent).

---

## 8. Šta slijedi poslije Faze 2

| Faza | Sadržaj |
|---|---|
| 3 | Šira baza znanja (dostava, plaćanje, reklamacije), otvaranje reklamacija, glas Azure TTS kao alternativa |
| 4 | Produkcijski server, više paralelnih poziva, PostgreSQL, monitoring i dnevni limit potrošnje |

---

## 9. Ograničenja o kojima treba znati

- Agent **ne izvršava** plaćanje ni rezervaciju — narudžbu zapisuje, operater potvrđuje.
- Tačan iznos dostave potvrđuje operater (po težini pošiljke).
- Kvalitet prepoznavanja zavisi od mikrofona/veze; kad govor nije razumljiv, agent traži ponavljanje
  umjesto da izmišlja.
- Potrošnja Gemini servisa se prati po pozivu (dashboard → „Potrošnja").
