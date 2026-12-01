// Dane demonstracyjne (fikcyjne firmy). Hasło do wszystkich kont demo: demo1234
const { openDb, hashPassword, newFanCode } = require('./db');

const PASSWORD = 'demo1234';

const BUSINESSES = [
  { club: 'ruch', email: 'drukarnia@demo.pl', name: 'Marek Nowak', company: 'Drukarnia Śląsk Print', industry: 'Druk i reklama', city: 'Chorzów',
    description: 'Ulotki, plakaty, banery i wizytówki. Szybkie terminy dla firm z klubowej rodziny.', phone: '600 100 200',
    offers: [
      { title: 'Druk ulotek A5 – 1000 szt.', category: 'Druk i reklama', description: 'Druk pełnokolorowy, papier kredowy 130 g.', fan_discount: '15% zniżki dla kibiców', for_fans: 1, for_business: 1 },
      { title: 'Banery reklamowe', category: 'Druk i reklama', description: 'Banery na płot, siatkę lub ogrodzenie stadionu.', fan_discount: '', for_fans: 0, for_business: 1 },
    ],
    needs: [{ title: 'Potrzebujemy nowej strony internetowej', category: 'IT i strony www', description: 'Prosta strona z cennikiem i formularzem zamówień.' }] },
  { club: 'ruch', email: 'it@demo.pl', name: 'Anna Kowalczyk', company: 'Niebieski Kod – software house', industry: 'IT i strony www', city: 'Katowice',
    description: 'Strony www, sklepy internetowe i aplikacje mobilne.', phone: '601 222 333',
    offers: [
      { title: 'Strona wizytówka dla firmy', category: 'IT i strony www', description: 'Projekt + wdrożenie w 14 dni.', fan_discount: '10% zniżki z kodem kibica', for_fans: 1, for_business: 1 },
    ],
    needs: [{ title: 'Potrzebuję wydrukować ulotki na targi', category: 'Druk i reklama', description: 'Ok. 2000 ulotek A5, dwustronnie.' }] },
  { club: 'ruch', email: 'pizzeria@demo.pl', name: 'Tomasz Wieczorek', company: 'Pizzeria Przy Stadionie', industry: 'Gastronomia', city: 'Chorzów',
    description: 'Pizza na cienkim cieście, catering na eventy firmowe.', phone: '602 444 555',
    offers: [
      { title: 'Pizza w dniu meczu', category: 'Gastronomia', description: 'Pokaż kod kibica przy zamówieniu.', fan_discount: '20% w dni meczowe', for_fans: 1, for_business: 0 },
      { title: 'Catering na spotkanie firmowe', category: 'Gastronomia', description: 'Do 50 osób.', fan_discount: '', for_fans: 0, for_business: 1 },
    ],
    needs: [] },
  { club: 'wisla', email: 'transport@demo.pl', name: 'Piotr Zieliński', company: 'Krak-Trans Logistyka', industry: 'Transport i logistyka', city: 'Kraków',
    description: 'Transport krajowy, przeprowadzki firm, busy na wyjazdy.', phone: '603 666 777',
    offers: [
      { title: 'Bus na wyjazd na mecz', category: 'Transport i logistyka', description: 'Bus 20-osobowy z kierowcą.', fan_discount: '10% dla grup kibiców', for_fans: 1, for_business: 1 },
      { title: 'Przeprowadzka biura', category: 'Transport i logistyka', description: 'Kompleksowo, z pakowaniem.', fan_discount: '', for_fans: 0, for_business: 1 },
    ],
    needs: [{ title: 'Szukamy biura rachunkowego', category: 'Księgowość i prawo', description: 'Pełna księgowość dla spółki z o.o.' }] },
  { club: 'wisla', email: 'ksiegowosc@demo.pl', name: 'Katarzyna Mazur', company: 'Biuro Rachunkowe Podgórze', industry: 'Księgowość i prawo', city: 'Kraków',
    description: 'Księgowość, kadry i płace, doradztwo podatkowe.', phone: '604 888 999',
    offers: [
      { title: 'Pierwszy miesiąc księgowości gratis', category: 'Księgowość i prawo', description: 'Dla nowych klientów – firm z klubowej rodziny.', fan_discount: '', for_fans: 0, for_business: 1 },
      { title: 'Rozliczenie PIT', category: 'Księgowość i prawo', description: 'Roczne rozliczenie podatku.', fan_discount: '30% zniżki dla kibiców', for_fans: 1, for_business: 0 },
    ],
    needs: [{ title: 'Potrzebuję wydrukować ulotki i wizytówki', category: 'Druk i reklama', description: '500 wizytówek i 1000 ulotek DL.' }] },
  { club: 'wisla', email: 'warsztat@demo.pl', name: 'Grzegorz Wójcik', company: 'Auto-Serwis Nowa Huta', industry: 'Motoryzacja', city: 'Kraków',
    description: 'Mechanika, wymiana opon, przeglądy.', phone: '605 123 456',
    offers: [
      { title: 'Wymiana opon', category: 'Motoryzacja', description: 'Z wyważeniem.', fan_discount: '15% dla kibiców', for_fans: 1, for_business: 1 },
    ],
    needs: [] },
];

const FANS = [
  { club: 'ruch', email: 'kibic.ruch@demo.pl', name: 'Jan Kibic' },
  { club: 'wisla', email: 'kibic.wisla@demo.pl', name: 'Ewa Kibic' },
];

function seed(db) {
  const hash = hashPassword(PASSWORD);
  const insUser = db.prepare('INSERT INTO users (email, password_hash, name, role, club, fan_code) VALUES (?, ?, ?, ?, ?, ?)');
  const insBiz = db.prepare('INSERT INTO businesses (user_id, company, industry, city, description, phone, website) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insOffer = db.prepare('INSERT INTO offers (business_id, title, description, category, fan_discount, for_fans, for_business) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insNeed = db.prepare('INSERT INTO needs (business_id, title, description, category) VALUES (?, ?, ?, ?)');
  db.exec('BEGIN');
  try {
    for (const b of BUSINESSES) {
      const id = Number(insUser.run(b.email, hash, b.name, 'business', b.club, newFanCode(b.club)).lastInsertRowid);
      insBiz.run(id, b.company, b.industry, b.city, b.description, b.phone, '');
      for (const o of b.offers) insOffer.run(id, o.title, o.description, o.category, o.fan_discount, o.for_fans, o.for_business);
      for (const n of b.needs) insNeed.run(id, n.title, n.description, n.category);
    }
    for (const f of FANS) insUser.run(f.email, hash, f.name, 'fan', f.club, newFanCode(f.club));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

if (require.main === module) {
  const db = openDb();
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) {
    console.log('Baza zawiera już dane – pomijam. Usuń plik data/app.db, aby zacząć od nowa.');
  } else {
    seed(db);
    console.log(`Gotowe. Konta demo (hasło: ${PASSWORD}):`);
    [...BUSINESSES, ...FANS].forEach((u) => console.log(` - ${u.email}`));
  }
}

module.exports = { seed, PASSWORD };
