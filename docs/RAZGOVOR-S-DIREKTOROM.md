# Razgovor sa direktorom i sa kolegama koji rade na 3CX-u

Ažurirano: 20.12.2026. · Namjena: da tačno znaš šta reći, kojim redom i koje podatke tražiti.

---

## DIO A — Razgovor sa direktorom

### A0. Prije ulaska (2 minute pripreme)

- Otvori `artifacts/uprava/ai-call-agent-sazetak.html` (štampaj jednu stranu ako treba).
- Otvori dashboard `http://127.0.0.1:3007` → stranica **Narudžbe** i **Pozivi** (pokazuje stvarne podatke).
- Imaj spremne tri broja: **163 poziva**, **8 narudžbi**, **3.706 proizvoda**.
- Ne nosi laptop da „nešto pokažeš uživo" ako nemaš 10 minuta interneta; bolje pokaži snimku ekrana i štampanu stranu.

### A1. Otvaranje (jedna rečenica — ne objašnjavaj tehnologiju)

> „Napravili smo AI agenta koji se javlja na telefonske pozive, razgovara bosanski, daje tačne cijene
> iz naše ponude i vodi narudžbu do adrese. Do sada je obradio 163 poziva, a najduži razgovor je
> trajao 8 minuta bez prekida."

**Zašto tako:** direktor ne treba da čuje „Gemini Live", „Asterisk", „SIP". On treba da čuje šta to
radi za firmu.

### A2. Tri stvari koje direktor mora zapamtiti

> 1. **Agent prodaje, ne samo odgovara.** Pita šta kupcu treba, predlaže 2–3 modela, nudi dodatke,
>    koristi količinski popust (5 / 7 / 10 %) kao razlog za veću kupovinu.
> 2. **Ne izmišlja.** Cijena i dostupnost uvijek dolaze iz baze — 3.706 proizvoda sa giga.ba,
>    osvježava se automatski svakih sat. Nikad neće reći cijenu koje nema.
> 3. **Ne blokira call centar.** Kad kupac traži čovjeka ili nešto što agent ne može, prebacuje poziv
>    ljudima. Agent radi i noću i vikendom."

### A3. Dokazi (kad pita „je li to stvarno radilo")

> „Sve je iz stvarnih poziva, ne iz demo snimka: 163 poziva, 8 zapisanih narudžbi sa imenom,
> prezimenom, telefonom i adresom, najduži razgovor 8 minuta 10 sekundi. Prije svakog puštanja
> prolazi 11 automatskih provjera — ako bilo šta ne radi, sistem to javi sam."

### A4. Šta tražiš od direktora (ne od IT-a)

> „Potrebno mi je **odobrenje za jedno testno puštanje** i jedna rečenica za IT: da nam naprave
> jednu ekstenziju u 3CX-u za AI. To je pet podataka i jedan testni poziv. Pravi pozivi kupaca
> ne idu na AI dok vi to ne odobrite."

Tri stvari koje direktor treba da odobri (reci ih odvojeno, ne u istoj rečenici):

1. **Ekstenzija za AI u 3CX-u** (IT napravi, ne diraju se rute).
2. **Testni poziv u radnom vremenu** — sa interne ekstenzije na AI, dok pravi pozivi normalno idu ljudima.
3. **Nakon uspješnog testa:** puštanje **noću/vikendom** (mali rizik, veliki efekat).

### A5. Kako odgovoriti na najčešća pitanja

| Direktor pita | Ti odgovaraš |
|---|---|
| „Hoće li zamijeniti ljude?" | „Ne. Agent prima pozive i filtrira; ljudi dobijaju kupce koji stvarno žele razgovarati. Noću i vikendom radi ono što danas niko ne radi." |
| „Šta ako kaže glupost kupcu?" | „Ne izmišlja cijene — sve dolazi iz baze. Ako govor nije razumljiv, traži ponavljanje. Ako nešto ne može, prebacuje na kolegu. Svaki poziv ima transkript i snimku, pa se svaki slučaj može provjeriti." |
| „Koliko košta?" | „Plaća se po potrošnji modela; potrošnja se mjeri po pozivu i vidi u dashboardu. Trenutno je to jedini trošak — server je naš, nema nove licence." |
| „Je li sigurno?" | „Ne dira BH Telecom trunk i ne dira postojeće rute. Test radimo na ekstenziji koja nije u nijednoj ruti — ako nešto ne radi, ukloni se ruta i sve je kao prije za minutu." |
| „Koliko traje do puštanja?" | „Jedan sat nakon što IT pošalje pet podataka." |
| „A zaštita podataka / snimke?" | „Snimke i transkripti ostaju kod nas, u našoj bazi. Pristup ima samo ovlašteno osoblje preko dashboarda." |
| „Zašto ne odmah sve pozive na AI?" | „Zato što prvo moramo vidjeti kako se ponaša u stvarnom razgovoru. Zato predlažem noćnu rutu kao prvi korak — tu nema rizika za dnevni rad." |

### A6. Čega NE treba govoriti

- Ne objašnjavaj kako radi model, SIP, Asterisk, Gemini — to je tehnički sloj, ne poslovni.
- Ne reci „još nije gotovo" — reci **„prva faza je gotova, čeka se jedan test u 3CX-u"**.
- Ne obećavaj da agent nikad neće pogriješiti. Reci: **„kad pogriješi, ne izmišlja cijenu i postoji snimka"**.
- Ne reci da će zamijeniti call centar. Reci: **„rasterećuje call centar"**.

---

## DIO B — Razgovor sa kolegama koji rade na 3CX-u

Ovi ljudi ne trebaju priču o prodaji — trebaju **tačno šta da kliknu**. Zato im daj podatke, ne objašnjenja.

### B1. Kako im objasniti šta već imamo (30 sekundi)

> „Imamo svoj telefonski server na kojem radi AI agent. On se ponaša kao **jedan SIP telefon** —
> kao da je još jedan agent u centrali. Ne diramo BH Telecom trunk i ne mijenjamo vaše rute.
> Treba nam da napravite **jednu novu ekstenziju** za AI i da nam pošaljete njene podatke."

### B2. Šta tačno tražiti (reci ovim redom, kao listu)

> 1. **Nova ekstenzija u 3CX-u za AI** — tip: **Generic SIP Phone** (ne „3CX Client/App", jer AI ne
>    koristi njihovu aplikaciju).
> 2. Pošaljite mi: **broj ekstenzije**, **Auth ID**, **lozinku**, **FQDN centrale** i **SIP port**
>    (5060 ili 5061).
> 3. Recite mi da li je za tu ekstenziju **obavezan TLS/SRTP** (ako jeste, prilagodim se).
> 4. **Broj reda (ring grupe)** u koji AI treba da prebaci poziv kad kupac traži čovjeka.
> 5. **Ne treba nam ruta** — ekstenzija ostaje van svih ruta dok ne kažemo da je test prošao.

### B3. Šta im reći da NE rade (da ne bi nešto pokvarili)

> „Molim vas da **ne mijenjate dolazne rute**, ne dodajete AI u red i ne dirate BH Telecom trunk.
> Samo napravite ekstenziju i pošaljite podatke. Rute mijenjamo tek kad test prođe, i to
> zajedno."

### B4. Ako te pitaju „a kako će AI primati poziv?"

> „Prvo testiramo direktno: ja pozovem tu ekstenziju iz svog internog telefona i provjerim da se
> AI javlja i da se čuje u oba smjera. Kad to prođe, vi dodate tu ekstenziju u red ili na noćnu
> rutu — kako vam je najlakše. Za transfer: AI poziva broj reda kao i svaki drugi agent."

### B5. Mreža — pitanje koje će oni prvi postaviti

> „Treba mi da 3CX može doći do našeg servera: **SIP** i **RTP**. Najsigurnije je da napravimo
> **VPN tunel** (WireGuard) između 3CX-a i nas, pa nijedan port nije javan. Ako VPN ne možete,
> onda prosljeđivanje portova UDP 5160 i UDP 12000–12199 na naš server i vaša allowlista IP adresa."

Bitno: **ne traži da oni otvaraju portove „za sve"** — samo za naše IP adrese.

### B6. Ako 3CX traži „IP adresu našeg servera", a mi je nemamo

Reci im ovo, to je normalna situacija:

> „Naš server trenutno nije na javnoj IP adresi. Dajte mi vaš FQDN i predlog — najbolje da
> napravimo VPN. Ako to ne ide, javit ću vam našu javnu IP adresu i portove koje treba proslijediti."

---

## DIO C — Plan testa koji im pokažeš (i koji ih uvjeri da ništa ne rizikuju)

| # | Akcija | Ko radi | Efekat na prave pozive |
|---|---|---|---|
| 1 | Napravljena ekstenzija `9001` (bez rute) | njihov IT | nema |
| 2 | Test: poziv sa interne ekstenzije na `9001` | ja | nema |
| 3 | Provjera: zvuk, cijena iz kataloga, prekidanje govorom | ja + oni slušaju | nema |
| 4 | Test transfera: „želim s čovjekom" → red | ja + oni | nema |
| 5 | Noćna ruta (van radnog vremena) | oni | samo noćni pozivi |
| 6 | IVR prva opcija na glavnom broju | oni, uz odobrenje direktora | svi pozivi |

Rečenica koju kažeš na kraju razgovora:

> „Do koraka 5 ni jedan pravi poziv ne prolazi kroz AI. Ako bilo šta ne radi, vi uklonite rutu i
> sistem je za minutu kao prije."

---

## DIO D — Šta nosiš sa sobom

- `artifacts/uprava/ai-call-agent-sazetak.html` — jedna strana za direktora.
- `docs/3CX-PRISTUP.md` — checklist za IT (može im se poslati kao tekst).
- Dashboard na laptopu: stranice **Narudžbe** i **Pozivi** (stvarni podaci).
- Papir sa pet podataka koje tražiš (da ih zapišeš dok ti govore).

---

## DIO E — Ako te pitaju „a šta ako nemamo vremena za sve to"

> „Cijeli posao sa vaše strane je **jedna ekstenzija i jedna ruta**. Mi sve ostalo radimo.
> Kad vam se uklopi u raspored, javite — do tada ništa ne stoji."
