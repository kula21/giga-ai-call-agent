/**
 * ZDRAVLJE GEMINI VEZE — zadnja greška koju je Google vratio.
 *
 * Zašto: kada ključ nije važeći, bude opozvan, ili kada na nalogu nema kredita,
 * poziv se normalno spaja ali AI ćuti. Dashboard je tada pokazivao „online",
 * što je zavaravalo. Sada se zadnja greška vidi u /api/status i u panelu.
 */

export interface GeminiHealth {
  lastError: string | null;
  at: number | null;
  /** Kratak, ljudski opis onoga što treba uraditi. */
  hint: string | null;
}

let state: GeminiHealth = { lastError: null, at: null, hint: null };

export function setGeminiError(message: string): void {
  const m = message.toLowerCase();
  let hint: string | null = null;

  if (m.includes('prepayment credits are depleted') || m.includes('billing')) {
    hint =
      'Na Google nalogu nema kredita. Dodaj sredstva na aistudio.google.com/projects ili koristi drugi projekat/nalog.';
  } else if (m.includes('api key not valid') || m.includes('api_key_invalid')) {
    hint = 'Gemini ključ nije važeći. Napravi novi na aistudio.google.com/apikey i upiši ga u .env.';
  } else if (m.includes('quota') || m.includes('rate limit') || m.includes('429')) {
    hint = 'Prekoračen limit zahtjeva. Sačekaj koji minut ili provjeri kvotu na Google nalogu.';
  } else if (m.includes('permission') || m.includes('403')) {
    hint = 'Ključ nema dozvolu za ovaj model. Provjeri da je Generative Language API uključen za taj projekat.';
  }

  state = { lastError: message, at: Date.now(), hint };
}

export function clearGeminiError(): void {
  state = { lastError: null, at: null, hint: null };
}

export function getGeminiHealth(): GeminiHealth {
  return state;
}
