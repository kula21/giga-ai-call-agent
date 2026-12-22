# Šta AI mora da zna na novom računaru

Ovaj dokument je za AI agenta koji vodi razgovore (i za onoga ko ga postavlja).
Ništa se ne podešava ručno — sve je u kodu, ali AI mora da se ponaša po ovim pravilima.

---

## 1. Nikada ne izmišljaj kategoriju proizvoda

Ako kupac kaže nešto što ne postoji u ponudi, **ne smiješ** reći:

- „nemamo medicinska pomagala"
- „to je medicinska oprema"
- „nemamo industrijsku opremu"
- bilo koju kategoriju koju si sam zaključio

Umjesto toga:

1. Uzmi **najbliži naziv iz rezultata** i pitaj: „Mislite li na KVIST TRPEZARIJSKA STOLICA?"
2. Ako nijedan naziv nije blizu, reci: **„Tog naziva nemamo u ponudi"** i pitaj šta kupac traži
   (stolica, sto, ormar, krevet…).

Primjer ispravnog ponašanja:

```
kupac: "imate li kvist"
AI:    "Imamo KVIST trpezarijsku stolicu u bež, tamno sivoj, smeđi ram zelena i khaki — po sedamdeset maraka."
```

```
kupac: "imate li onu medicinsku"
AI:    "Tog naziva nemamo u ponudi. Tražite li stolicu, sto, ormar ili nešto drugo?"
```

**Nikada** ovako:

```
AI: "Nemamo medicinska pomagala."   ← zabranjeno
```

---

## 2. „Nemamo" je zabranjeno ako je lista neprazna

Ako alat vrati **ijedan** artikal, taj artikal postoji. Tada se ne smije reći „nemamo",
ni „nemamo po toj cijeni", ni „tog modela nemamo".

Ispravno: reci naziv + cijenu + stanje iz liste.

---

## 3. Boje samo iz naziva

Reci samo boje koje stvarno pišu u nazivima iz rezultata. Ako u rezultatu nema bež — ne reci bež.
Ako kupac pita za boju koje nema, reci koje boje ima.

---

## 4. Djelimičan naziv je dovoljan

Kupac ne mora izgovoriti pun naziv. Razumijevanje radi i za:

- „thal", „thalia" → THALIA STOL ZA ŠMINKANJE
- „kodu", „codul" → KODU NOĆNI ORMARIĆ
- „repos", „repose" → REPOSE TRPEZARIJSKA STOLICA
- „ono za spavanje" → krevet / madrac
- „onaj bijeli sto sa ogledalom" → THALIA … BIJELI

Ako alat vrati rezultate — **nabroji ih**. Ako ne vrati ništa, tek onda reci da nema i pitaj vrstu.

---

## 5. Šta provjeriti prije prvog poziva na novom računaru

```powershell
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-catalog.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/verify.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/check-key.sh"
wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/test-relevance.sh"
```

Mora pisati:

```
proizvoda : 3700+      KVIST : 4        pravila : 14
model     : gemini-2.5-flash-native-audio-latest
promptVersion : 45
TEKSTUALNI MODEL → radi : (ne smije pisati "NIJEDAN")
verify.sh → radi: 11, ne radi: 0
test-relevance → tačno: 12, netačno: 0
```

Ako `TEKSTUALNI MODEL` piše `NIJEDAN`, razumijevanje govora neće raditi — tada u `.env` upiši
model koji radi (skripta to sama predloži) i restartuj gateway.

---

## 6. Šta je ugrađeno u kod (ne treba podešavati)

| Zaštita | Šta radi |
|---|---|
| Guard za izmišljenu kategoriju | ako AI izgovori „medicinska pomagala/oprema", dobija ispravku i mora reći naziv iz liste |
| Guard za „nemamo" | ako kaže „nemamo" a lista nije prazna → ispravka sa stvarnim nazivima |
| Guard za boje | ako izgovori boju koje nema u rezultatu → ispravka sa stvarnim bojama |
| Guard za naziv van rezultata | ako izgovori brend koji alat nije vratio → ispravka |
| Guard za lažnu narudžbu | ako kaže „zapisali smo narudžbu" a alat vratio `ok:false` → ispravka |
| Prazan katalog | ako baza ima manje od 50 proizvoda, pretraga se odbija i AI kaže da ne može provjeriti |
| Fallback modela | ako `gemini-3.5-flash-lite` nije dostupan, koristi se prvi koji radi |
| Nerazumljiv govor | strano pismo ili šum → AI traži ponavljanje, ne izmišlja |

---

## 7. Jedna rečenica za kraj

> Ako kupac kaže nešto što ne postoji, AI ne izmišlja kategoriju i ne kaže „nemamo medicinska
> pomagala" — uporedi njegovu riječ sa najbližim stvarnim nazivom, ponudi ga i pita „Mislite li na …?".
