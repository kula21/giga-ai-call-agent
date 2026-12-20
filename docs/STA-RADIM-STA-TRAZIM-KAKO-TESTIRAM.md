# Šta sam napravio, šta trebam uraditi, šta tražiti i kako testirati

Napisano običnim jezikom. Bez tehničkih pojmova, osim gdje se mora.

---

## 1. Šta sam napravio

Napravio sam **program koji se javlja na telefon umjesto čovjeka**.

Kad neko pozove, program se javi, sasluša šta kupac traži, provjeri u našoj ponudi koliko to košta
i ima li na stanju, kaže cijenu i pomogne da se naruči. Ako kupac traži čovjeka — prebaci ga u
call centar.

Sastoji se od četiri dijela:

| Dio | Šta radi | Kao poređenje |
|---|---|---|
| **Centrala (Asterisk)** | prima poziv i drži vezu | kao razvodna tabla za telefone |
| **Moj program** | sluša, razumije, odgovara, traži po katalogu | kao mozak koji govori |
| **Baza** | čuva katalog, pozive i narudžbe | kao Excel koji se sam puni |
| **Panel** | pokazuje šta se dešava | kao kontrolna tabla |

Dokazi da radi: **163 poziva**, najduži **8 minuta** bez prekida, **8 zapisanih narudžbi**,
**3.706 proizvoda** u ponudi.

---

## 2. Šta ja trebam uraditi (moji koraci)

1. **Čekam pet podataka** od kolega koji održavaju 3CX (spisak je dolje).
2. Kad dobijem podatke, **upišem ih u jedan fajl** (5 redova) i pokrenem jednu komandu.
3. **Provjerim** da se program prijavio u 3CX — to je jedan red teksta u logu.
4. **Napravim testni poziv** sa internog telefona.
5. **Javim rezultat** i, ako je sve u redu, tražim odobrenje za puštanje noću.

Ništa ne treba kupovati i ništa ne treba mijenjati u postojećoj centrali.

---

## 3. Šta tražim od njih (5 stvari + 1 odluka)

Pošalji im ovo, riječ po riječ:

> Trebamo jednu novu ekstenziju u 3CX-u za AI agenta. Molim vas:
>
> 1. Napravite ekstenziju, npr. **9001**, tip **Generic SIP Phone** (običan SIP telefon, ne 3CX aplikacija).
> 2. Pošaljite nam: **broj ekstenzije**, **Auth ID**, **lozinku**, **adresu centrale (FQDN)** i **SIP port** (5060 ili 5061).
> 3. Recite nam da li je za tu ekstenziju **obavezno šifrovanje (TLS/SRTP)**.
> 4. Pošaljite **broj reda** (grupe) u koji AI treba da prebaci poziv kad kupac traži čovjeka.
> 5. Nemojte tu ekstenziju stavljati u redove ni u rute — ostaje slobodna dok test ne prođe.
>
> Ne treba nam administratorski pristup, ne trebaju nam lozinke drugih ekstenzija, i ne mijenjamo
> BH Telecom trunk.

**Odluka koju donosimo mi (ne oni):** gdje se AI prvi javlja — noću, kao prva opcija u automatskom
meniju, ili kao član reda. Predlažem **prvo noću**, jer tu nema nikakvog rizika za dnevni rad.

---

## 4. Kako testirati, a da ne utiče na prave pozive

Ključ: **AI ekstenzija nije povezana ni sa jednom rutom.** Znači — kad kupac pozove firmu, poziv
ide ljudima kao i do sada. AI se testira posebno.

| Korak | Šta radim | Da li kupci osjete |
|---|---|---|
| 1 | Kolege naprave ekstenziju `9001`, ali je nigdje ne povežu | ne |
| 2 | Ja pozovem `9001` iz svog internog telefona | ne |
| 3 | Provjerim: čuje li se u oba smjera, kaže li tačnu cijenu, stane li kad je prekinem | ne |
| 4 | Kažem „želim razgovarati s čovjekom" — poziv mora otići u red call centra | ne |
| 5 | Tek poslije toga: kolege uključe **noćnu rutu** (samo van radnog vremena) | samo noćni pozivi |
| 6 | Na kraju, uz odobrenje: AI postaje prva opcija u meniju | svi pozivi |

**Ako bilo šta ne radi:** u 3CX-u se ukloni ruta i sve je kao prije za manje od minute. Ne dira se
ni trunk ni postojeće rute.

---

## 5. Šta ću im pokazati kad test prođe

- AI se javlja i razgovara bosanski.
- Cijene i stanje su tačni, iz naše ponude.
- Narudžba se zapisuje i vidi u panelu (ime, prezime, telefon, adresa).
- Kad kupac traži čovjeka — poziv ide u njihov red.
- Svaki poziv ima snimku i transkript.

---

## 6. Jedna rečenica za sastanak

> „Napravio sam program koji se javlja umjesto čovjeka, govori bosanski, daje tačne cijene iz naše
> ponude i zapisuje narudžbu. Da bi proradio u našoj centrali, treba mi jedna nova ekstenzija i broj
> reda. Test radim tako što tu ekstenziju niko ne poveže — pravi pozivi ne prolaze kroz AI dok vi
> ne odobrite."
