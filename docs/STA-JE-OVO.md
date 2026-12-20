# Šta je ovo — objašnjenje na bosanskom

Dokument objašnjava, običnim jezikom i bez žargona, šta je napravljeno, kako funkcioniše i šta je
potrebno da bi proradilo u stvarnoj centrali.

---

## 1. Ukratko

Ovo je **AI telefonski agent** koji se javlja na pozive kupaca umjesto čovjeka. Razgovara bosanskim
jezikom, daje stvarne cijene i stanje iz ponude `giga.ba`, pomaže kupcu da izabere artikal, zapisuje
narudžbu i, kada kupac traži čovjeka, prebacuje poziv u call centar.

Postoje tri glavna dijela:

1. **Telefonija** — server koji prima i šalje pozive (Asterisk).
2. **Mozak** — servis koji razumije govor i vodi razgovor (gateway + Gemini).
3. **Panel** — stranica na kojoj se vidi šta se dešava: pozivi, transkripti, narudžbe.

---

## 2. Kako izgleda jedan poziv, korak po korak

1. Kupac pozove broj firme.
2. Poziv dolazi preko BH Telecom trunka u 3CX centralu.
3. 3CX prosljeđuje poziv na naš server (za sada na testnu ekstenziju `9001`).
4. Naš server preuzima poziv i uspostavlja dvosmjerni zvuk.
5. Agent se javlja: „Dobar dan, dobili ste Giga.ba. Kako vam mogu pomoći?"
6. Kupac govori. Agent razumije rečenicu, pretraži katalog i odgovara **tačnom cijenom i stanjem**.
7. Ako kupac želi kupiti, agent uzima podatke redom: ime, prezime, telefon, adresa, poštanski broj.
8. Narudžba se zapisuje u bazu i odmah se vidi u panelu.
9. Ako kupac traži čovjeka — poziv se prebacuje u red call centra.
10. Kada kupac završi razgovor, agent se ne pozdravlja prvi: pita „Možemo li Vam još nešto pomoći?"

---

## 3. Šta agent zna da radi

### Prodaja

- Pita za šta kupcu treba artikal (soba, broj osoba, prostor) i tek onda predlaže.
- Nudi **dva do tri modela**: najpovoljniji, srednji i najbolji, sa kratkim objašnjenjem razlike.
- Uz glavni artikal predlaže i dodatak koji ima smisla (uz stolicu jastuk, uz sto stolice).
- Koristi količinski popust kao razlog za veću kupovinu: 2–4 komada 5 %, 5–9 komada 7 %,
  10 i više 10 %.
- Zatvara razgovor alternativom: „Želite li crnu ili bijelu?" umjesto „Želite li?"

### Podaci

- Cijena i dostupnost **uvijek dolaze iz baze**, nikada se ne izmišljaju.
- Katalog ima **3.706 proizvoda** i osvježava se automatski svakih sat vremena.
- Ako kupac pogrešno izgovori naziv („kodu", „codul", „chado", „ono za spavanje"), agent pronalazi
  pravi artikal ili pita koji tačno misli.
- Ako traženi artikal ne postoji, agent to kaže otvoreno — ne nudi nešto drugo kao da je isto.

### Narudžba

- Podaci se uzimaju jedan po jedan, istim redom, bez ponovnog pitanja onoga što je već rečeno.
- Agent ponovi narudžbu na kraju da kupac potvrdi.
- Ako nešto nedostaje, agent pita samo taj podatak.
- Svaki poziv ima **transkript i snimku**, pa se svaki slučaj može provjeriti.

### Pravila razgovora

- Nikada ne prekida razgovor prvi; uvijek pita „Možemo li Vam još nešto pomoći?"
- Odmah utihne kada kupac upadne u riječ.
- Kada kupac traži čovjeka ili ima žalbu — prebacuje poziv kolegi.
- Ne obećava ono što ne postoji: tačan iznos dostave potvrđuje operater, jer zavisi od težine.

---

## 4. Šta je do sada urađeno i dokazano

| Pokazatelj | Vrijednost |
|---|---|
| Obrađenih poziva | 163 |
| Najduži razgovor bez prekida | 8 minuta 10 sekundi |
| Zapisanih narudžbi | 8 (sa imenom, prezimenom, telefonom i adresom) |
| Proizvoda u katalogu | 3.706 |
| Vrijeme do prvog glasa | 1,7–2,1 sekunde |
| Tačnost pretrage kataloga | oko 97 % (mjereno na uzorku proizvoda) |
| Automatske provjere prije rada | 11 od 11 prolazi |

---

## 5. Šta je potrebno da bi proradilo u 3CX-u

Od kolega koje održavaju 3CX potrebno je **pet podataka**:

1. Broj nove ekstenzije za agenta, npr. `9001` (tip: običan SIP telefon, ne 3CX aplikacija).
2. Auth ID i lozinka te ekstenzije.
3. Adresa centrale (FQDN) i SIP port, npr. `giga.3cx.hr` i `5060`.
4. Broj reda u koji agent prebacuje poziv kada kupac traži čovjeka.
5. Gdje agent treba da se javlja: noću, kao prva opcija u automatskom meniju ili kao član reda.

**Ne treba nam:** administratorski pristup 3CX-u, lozinke drugih ekstenzija, pristup snimcima drugih
razgovora. **BH Telecom trunk se ne dira.**

---

## 6. Kako se testira, bez rizika za call centar

Test se radi na ekstenziji koja **nije u nijednoj ruti**, pa pravi pozivi kupaca i dalje idu ljudima.

| Korak | Šta se radi | Rizik za kupce |
|---|---|---|
| 1 | Ekstenzija `9001` postoji, ali nije povezana ni sa jednom rutom | nema |
| 2 | Poziv sa interne ekstenzije na `9001` | nema |
| 3 | Provjera: zvuk u oba smjera, cijena iz kataloga, prekidanje govorom | nema |
| 4 | „Želim razgovarati s čovjekom" — poziv ide u red call centra | nema |
| 5 | Noćna ruta (samo van radnog vremena) | samo noćni pozivi |
| 6 | Prva opcija u automatskom meniju | svi pozivi, uz odobrenje |

Ako bilo šta ne radi, dovoljno je u 3CX-u ukloniti rutu i pozivi se vraćaju ljudima u roku od minute.

---

## 7. Šta još nije urađeno

- Agent trenutno radi na jednom računaru; za stalni rad treba server koji se sam podiže.
- Baza je lokalna (SQLite) i dovoljna je za jednu lokaciju; za više lokacija bi trebala veća baza.
- Istovremeno se može voditi do pet razgovora; to se povećava po potrebi.
- Ne postoji dnevni limit potrošnje modela (potrošnja se prati, ali se ne zaustavlja automatski).
- Snimke se čuvaju lokalno, bez automatskog brisanja po roku.

Sve to su teme za završnu fazu, prije ozbiljnog puštanja u rad.

---

## 8. Mali rječnik pojmova

| Pojam | Šta znači |
|---|---|
| **SIP** | Protokol kojim telefonske centrale dogovaraju pozive. |
| **RTP** | Protokol kojim ide sam zvuk tokom razgovora. |
| **Asterisk** | Besplatna telefonska centrala (softver) koja prima i usmjerava pozive. |
| **3CX** | Centrala koju firma koristi; u njoj rade agenti call centra. |
| **Trunk** | Linija prema operateru (u našem slučaju BH Telecom). |
| **Ekstenzija** | Jedan telefonski „broj" unutar centrale, npr. `9001`. |
| **Kodek (µ-law)** | Način pretvaranja zvuka u podatke; µ-law je standard za telefonski zvuk. |
| **Transkript** | Tekstualni zapis razgovora. |
| **Barge-in** | Prekidanje agenta dok govori; agent odmah utihne. |
| **Katalog** | Spisak proizvoda sa cijenama i stanjem, preuzet sa `giga.ba`. |

---

## 9. U jednoj rečenici

> Telefonski agent koji se javlja umjesto čovjeka, govori bosanski, prodaje iz stvarne ponude
> firme, zapisuje narudžbu i prebacuje kupca na kolegu kada treba — a pušta se u rad tek nakon
> testa koji ne dira nijedan pravi poziv.
