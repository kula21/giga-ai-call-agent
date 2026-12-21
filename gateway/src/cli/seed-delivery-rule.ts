import { Store } from '../store/db.ts';

const naslov = 'Rok dostave — 2 do 3 radna dana';
const odgovor =
  'Rok dostave je dva do tri radna dana. ' +
  'Reci to kupcu u dvije situacije: (1) kada kupac pita za dostavu ili kada stiže pošiljka, i ' +
  '(2) uvijek nakon što je narudžba zapisana — u istoj rečenici sa potvrdom narudžbe. ' +
  'Formulacija: „Rok dostave je dva do tri radna dana." ' +
  'Ne izmišljaj drugačiji rok, ne obećavaj brže i ne govori „za dva dana" ako kupac ne pita. ' +
  'Trošak dostave je i dalje minimalno deset maraka, obračun po težini, a tačan iznos potvrđuje operater.';

const store = new Store(process.env.DB_PATH ?? process.argv[2] ?? '');
const postoji = store.listRules(false).some((r) => r.title.toLowerCase() === naslov.toLowerCase());
if (postoji) {
  console.log('pravilo vec postoji:', naslov);
} else {
  store.createRule({ title: naslov, answer: odgovor, triggers: 'dostava, rok, kada stize, kada stiže, koliko traje dostava, isporuka', priority: 26 });
  console.log('dodano pravilo:', naslov);
}
const sva = store.listRules(false);
console.log('ukupno pravila:', sva.length);
