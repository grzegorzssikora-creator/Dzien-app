'use strict';
// Dane demonstracyjne (wszystkie firmy i osoby są fikcyjne). Hasło do kont demo: demo1234
const DB = require('./db');
const { hashPassword } = require('./auth');

function seed(db) {
  const d = db.data;
  const now = Date.now();
  let t = 0;
  const ts = () => new Date(now - (t += 3600_000)).toISOString();

  const mkUser = (email, name, role, clubs, company = null) => {
    const { salt, hash } = hashPassword('demo1234');
    const u = { id: DB.id(), email, name, role, clubs, company, salt, passwordHash: hash, createdAt: ts() };
    d.users.push(u);
    return u;
  };
  const offer = (owner, o) =>
    d.offers.push({ id: DB.id(), ownerId: owner.id, description: '', benefit: '', code: '', active: true, createdAt: ts(), ...o });
  const need = (owner, n) =>
    d.needs.push({ id: DB.id(), ownerId: owner.id, description: '', inReturn: '', open: true, createdAt: ts(), ...n });

  const drukarnia = mkUser('drukarnia@demo.pl', 'Anna Nowak', 'business', ['ruch'], {
    name: 'Drukarnia Śląska (demo)', industry: 'Druk i reklama', city: 'Chorzów',
    description: 'Ulotki, plakaty, banery, wizytówki. Druk cyfrowy i offsetowy.', phone: '+48 600 000 001', website: '',
  });
  const warsztat = mkUser('warsztat@demo.pl', 'Piotr Kowalski', 'business', ['ruch'], {
    name: 'Auto Serwis Niebieski (demo)', industry: 'Motoryzacja', city: 'Chorzów',
    description: 'Mechanika, wymiana opon, diagnostyka komputerowa.', phone: '+48 600 000 002', website: '',
  });
  const kancelaria = mkUser('kancelaria@demo.pl', 'Marta Zielińska', 'business', ['ruch', 'wisla'], {
    name: 'Kancelaria Rachunkowa Bilans (demo)', industry: 'Prawo i księgowość', city: 'Katowice',
    description: 'Księgowość dla małych firm, kadry i płace, doradztwo podatkowe.', phone: '+48 600 000 003', website: '',
  });
  const studio = mkUser('studio@demo.pl', 'Tomasz Wiśniewski', 'business', ['wisla'], {
    name: 'Studio WWW Wawel (demo)', industry: 'IT i strony www', city: 'Kraków',
    description: 'Strony internetowe, sklepy online, kampanie Google i Facebook.', phone: '+48 600 000 004', website: '',
  });
  const pizzeria = mkUser('pizzeria@demo.pl', 'Katarzyna Lewandowska', 'business', ['wisla'], {
    name: 'Pizzeria Pod Białą Gwiazdą (demo)', industry: 'Gastronomia', city: 'Kraków',
    description: 'Pizza z pieca opalanego drewnem, catering na eventy firmowe.', phone: '+48 600 000 005', website: '',
  });
  const transport = mkUser('transport@demo.pl', 'Michał Wójcik', 'business', ['wisla'], {
    name: 'TransKrak Logistyka (demo)', industry: 'Transport i logistyka', city: 'Kraków',
    description: 'Przeprowadzki, transport towarów, kurier miejski.', phone: '+48 600 000 006', website: '',
  });

  mkUser('kibic.ruch@demo.pl', 'Jan Kibic', 'fan', ['ruch']);
  mkUser('kibic.wisla@demo.pl', 'Ewa Kibic', 'fan', ['wisla']);

  // Oferty B2B — wymiana usług
  offer(drukarnia, { audience: 'b2b', title: 'Druk ulotek A5 — 5000 szt.', category: 'Druk i reklama',
    description: 'Druk dwustronny, papier kreda 135 g. Realizacja do 3 dni.', benefit: 'Barter lub -30% dla sieci' });
  offer(kancelaria, { audience: 'b2b', title: 'Pełna księgowość przez 3 miesiące', category: 'Prawo i księgowość',
    description: 'Dla jednoosobowych działalności i spółek do 10 pracowników.', benefit: 'Barter za usługi marketingowe' });
  offer(studio, { audience: 'b2b', title: 'Strona wizytówka dla firmy', category: 'IT i strony www',
    description: 'Responsywna strona do 5 podstron, z formularzem kontaktowym.', benefit: 'Barter lub -25%' });
  offer(transport, { audience: 'b2b', title: 'Transport materiałów na mecz / event', category: 'Transport i logistyka',
    description: 'Bus do 3,5 t z kierowcą, cała Małopolska i Śląsk.', benefit: 'Barter' });
  offer(warsztat, { audience: 'b2b', title: 'Przegląd floty samochodów firmowych', category: 'Motoryzacja',
    description: 'Przegląd i diagnostyka do 5 aut.', benefit: '-20% dla firm z sieci' });

  // Oferty dla kibiców
  offer(drukarnia, { audience: 'fans', title: 'Własna flaga / transparent kibica', category: 'Druk i reklama',
    benefit: '-20% na druk wielkoformatowy', code: 'RUCH20' });
  offer(warsztat, { audience: 'fans', title: 'Wymiana opon przed sezonem', category: 'Motoryzacja',
    benefit: '-15% na robociznę po okazaniu karnetu', code: 'NIEBIESCY15' });
  offer(kancelaria, { audience: 'fans', title: 'Rozliczenie PIT', category: 'Prawo i księgowość',
    benefit: 'PIT-37 za 49 zł zamiast 99 zł', code: 'KIBIC-PIT' });
  offer(pizzeria, { audience: 'fans', title: 'Pizza w dzień meczu', category: 'Gastronomia',
    benefit: 'Druga pizza za pół ceny w dniu meczu', code: 'WISLA50' });
  offer(studio, { audience: 'fans', title: 'Strona dla Twojej działalności', category: 'IT i strony www',
    benefit: '-10% dla kibiców Wisły', code: 'BIALAGWIAZDA' });

  // Potrzeby
  need(pizzeria, { title: 'Potrzebuję wydrukować 3000 ulotek z menu', category: 'Druk i reklama',
    description: 'Ulotki DL, dwustronne, do końca miesiąca.', inReturn: 'Catering na spotkanie firmowe do 20 osób' });
  need(warsztat, { title: 'Szukam kogoś do prowadzenia Facebooka', category: 'Marketing i social media',
    description: '2–3 posty tygodniowo + reklama lokalna.', inReturn: 'Serwis aut firmowych' });
  need(studio, { title: 'Księgowa dla nowej spółki z o.o.', category: 'Prawo i księgowość',
    inReturn: 'Strona www lub sklep internetowy' });

  db.save();
}

module.exports = { seed };
