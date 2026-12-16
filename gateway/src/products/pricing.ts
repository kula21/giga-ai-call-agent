/**
 * OBRAČUN CIJENE I KOLIČINSKIH POPUSTA — jedno mjesto za sve alate.
 *
 * Pravilo (vlasnik, 16.12.2026):
 *   2–4 ista artikla  -> 5%
 *   5–9 istih artikala -> 7%
 *   10 i više          -> 10%
 * Ništa preko toga. Popust važi samo za ISTI artikal (ista boja, iste dimenzije)
 * i ne sabira se sa drugim popustima.
 *
 * Model NIKAD ne smije računati u glavi — uvijek dobija izračunato odavde.
 */

export interface Stavka {
  naziv: string;
  kolicina: number;
  cijena: number | null;
  /** Ključ artikla (handle iz kataloga) — da se iste varijante grupišu. */
  kljuc?: string;
}

export interface Grupa {
  artikal: string;
  kolicina: number;
  cijena_kom: number | null;
  medjukolicina: number;
  popust_procenat: number;
  popust_km: number;
}

export interface Obracun {
  grupe: Grupa[];
  ukupno_prije_popusta_km: number;
  popust_ukupno_km: number;
  ukupno_km: number;
  /** Samo grupe koje imaju popust (za izgovor kupcu). */
  popusti: Grupa[];
  /** Ima li uopšte popusta. */
  ima_popusta: boolean;
}

export function popustZaKolicinu(kolicina: number): number {
  if (kolicina >= 10) return 10;
  if (kolicina >= 5) return 7;
  if (kolicina >= 2) return 5;
  return 0;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function obracunaj(stavke: Stavka[]): Obracun {
  const grupeMap = new Map<string, { kolicina: number; vrijednost: number; naziv: string; poznataCijena: boolean }>();

  for (const s of stavke) {
    const key = (s.kljuc ?? s.naziv).toLowerCase().trim();
    const g = grupeMap.get(key) ?? { kolicina: 0, vrijednost: 0, naziv: s.naziv, poznataCijena: s.cijena !== null };
    g.kolicina += s.kolicina;
    g.vrijednost += (s.cijena ?? 0) * s.kolicina;
    g.poznataCijena = g.poznataCijena && s.cijena !== null;
    grupeMap.set(key, g);
  }

  const grupe: Grupa[] = [];
  let ukupnoPrije = 0;
  let popustUkupno = 0;

  for (const g of grupeMap.values()) {
    const pct = popustZaKolicinu(g.kolicina);
    const popust = round2(g.vrijednost * (pct / 100));
    ukupnoPrije += g.vrijednost;
    popustUkupno += popust;
    grupe.push({
      artikal: g.naziv,
      kolicina: g.kolicina,
      cijena_kom: g.kolicina > 0 && g.poznataCijena ? round2(g.vrijednost / g.kolicina) : null,
      medjukolicina: round2(g.vrijednost),
      popust_procenat: pct,
      popust_km: popust,
    });
  }

  const popusti = grupe.filter((g) => g.popust_procenat > 0);
  return {
    grupe,
    ukupno_prije_popusta_km: round2(ukupnoPrije),
    popust_ukupno_km: round2(popustUkupno),
    ukupno_km: round2(ukupnoPrije - popustUkupno),
    popusti,
    ima_popusta: popusti.length > 0,
  };
}
