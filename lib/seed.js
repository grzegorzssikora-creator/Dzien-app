'use strict';
const DB = require('./db');
const { hashPassword } = require('./auth');

// Prawdziwi sponsorzy i partnerzy Wisły Kraków według publicznych komunikatów (stan: grudzień 2026).
// Dodawani jako profile „do przejęcia”: bez konta, bez ofert i bez danych kontaktowych.
// Oferty pojawią się dopiero, gdy firma sama założy konto. Lista może być niepełna lub nieaktualna.
const REAL_SPONSORS = [
  {
    name: 'Superbet', tier: 'Sponsor strategiczny', industry: 'Rozrywka i zakłady', city: '',
    description: 'Sponsor strategiczny klubu z umową do czerwca 2029 r., logo na froncie koszulki pierwszej drużyny.',
    source: 'https://www.proto.pl/aktualnosci/superbet-i-texom-inwestuja-w-wisle-krakow-nowe-umowy-sponsorskie-klubu/',
  },
  {
    name: 'TEXOM', tier: 'Oficjalny sponsor', industry: 'Budownictwo i drogi', city: '',
    description: 'Oficjalny sponsor Akademii Piłkarskiej i oficjalny partner klubu w sezonie 2026/2027.',
    source: 'https://www.proto.pl/aktualnosci/superbet-i-texom-inwestuja-w-wisle-krakow-nowe-umowy-sponsorskie-klubu/',
  },
  {
    name: 'JD Sports', tier: 'Oficjalny sponsor', industry: 'Odzież i sport', city: '',
    description: 'Sieć sklepów z odzieżą i obuwiem sportowym. Logo na rękawie koszulki pierwszej drużyny od kwietnia 2026 r.',
    source: 'https://www.radiokrakow.pl/aktualnosci/sport/wisla-krakow-z-nowym-globalnym-sponsorem-jd-sports-na-koszulkach-bialej-gwiazdy/',
  },
  {
    name: 'Krakowska Palarnia Kawy', tier: 'Oficjalny partner', industry: 'Kawa, żywność i napoje', city: 'Kraków',
    description: 'Krakowska palarnia kawy, oficjalny partner Białej Gwiazdy. Klub zapowiedział wspólny produkt na 120-lecie Wisły.',
    source: 'https://wislakrakow.com/en/blogs/news/wisla-krakow-przedluza-wspolprace-z-krakowska-palarnia-kawy',
  },
  {
    name: 'Maxfliz', tier: 'Oficjalny partner', industry: 'Wnętrza i wykończenia', city: 'Kraków',
    description: 'Krakowski salon wnętrz, partner Wisły od 2017 r.',
    source: 'https://wislakrakow.com/en/pages/partnerzy-nid8a',
  },
  {
    name: 'Expander IT Integrator', tier: 'Oficjalny partner', industry: 'IT i technologie', city: '',
    description: 'Integrator IT, współpracuje z Wisłą od 2014 r.',
    source: 'https://wislakrakow.com/en/pages/partnerzy-nid8a',
  },
  {
    name: 'PRODiM', tier: 'Oficjalny partner', industry: 'Budownictwo i drogi', city: '',
    description: 'Firma drogowa z okolic Krakowa, jeden z ważniejszych partnerów klubu.',
    source: 'https://shop.wislakrakow.com/en/blogs/news/prodim-przedluza-wspolprace-z-wisla-krakow',
  },
  {
    name: 'Creative Group 303', tier: 'Oficjalny partner', industry: 'Marketing i eventy', city: '',
    description: 'Firma produkująca wydarzenia.',
    source: 'https://wislakrakow.com/en/pages/partnerzy-nid8a',
  },
];

// Fikcyjne firmy demonstracyjne (oznaczone „demo”), żeby pokazać zakupy i wymiany. Hasło: demo1234
function seed(db, { demo = true } = {}) {
  const d = db.data;
  const now = Date.now();
  let t = 0;
  const ts = () => new Date(now - (t += 3600_000)).toISOString();

  for (const s of REAL_SPONSORS) {
    d.users.push({
      id: DB.id(), email: null, name: s.name, role: 'business', clubs: ['wisla'], unclaimed: true, source: s.source,
      company: { name: s.name, tier: s.tier, industry: s.industry, city: s.city, description: s.description, phone: '', website: '' },
      createdAt: ts(),
    });
  }
  if (!demo) return db.save();

  const mkUser = (email, name, role, clubs, company = null) => {
    const { salt, hash } = hashPassword('demo1234');
    const u = { id: DB.id(), email, name, role, clubs, company, salt, passwordHash: hash, createdAt: ts() };
    d.users.push(u);
    return u;
  };
  const offer = (owner, o) =>
    d.offers.push({ id: DB.id(), ownerId: owner.id, description: '', benefit: '', code: '', price: '', buyUrl: '', active: true, createdAt: ts(), ...o });
  const need = (owner, n) =>
    d.needs.push({ id: DB.id(), ownerId: owner.id, description: '', inReturn: '', open: true, createdAt: ts(), ...n });
  const biz = (email, name, clubs, company) => mkUser(email, name, 'business', clubs, { phone: '', website: '', ...company });

  const palarnia = biz('palarnia@demo.pl', 'Adam Kawowy', ['wisla'], {
    name: 'Palarnia Przykładowa (demo)', tier: 'Oficjalny partner', industry: 'Kawa, żywność i napoje', city: 'Kraków',
    description: 'Kawa świeżo palona, sprzedaż online i kawa do biur.', phone: '+48 600 000 010',
  });
  const pizzeria = biz('pizzeria@demo.pl', 'Katarzyna Lewandowska', ['wisla'], {
    name: 'Pizzeria Pod Gwiazdą (demo)', tier: 'Partner biznesowy', industry: 'Gastronomia', city: 'Kraków',
    description: 'Pizza z pieca opalanego drewnem, catering na eventy firmowe.', phone: '+48 600 000 005',
  });
  const drukarnia = biz('drukarnia@demo.pl', 'Anna Nowak', ['wisla', 'ruch'], {
    name: 'Drukarnia Przykładowa (demo)', tier: 'Członek klubu biznesu', industry: 'Druk i reklama', city: 'Kraków',
    description: 'Ulotki, plakaty, banery, wizytówki.', phone: '+48 600 000 001',
  });
  const kancelaria = biz('kancelaria@demo.pl', 'Marta Zielińska', ['wisla'], {
    name: 'Biuro Rachunkowe Przykładowe (demo)', tier: 'Partner biznesowy', industry: 'Prawo i księgowość', city: 'Kraków',
    description: 'Księgowość dla małych firm, kadry i płace.', phone: '+48 600 000 003',
  });
  const warsztat = biz('warsztat@demo.pl', 'Piotr Kowalski', ['ruch'], {
    name: 'Auto Serwis Przykładowy (demo)', tier: 'Partner biznesowy', industry: 'Motoryzacja', city: 'Chorzów',
    description: 'Mechanika, opony, diagnostyka.', phone: '+48 600 000 002',
  });

  mkUser('kibic.wisla@demo.pl', 'Ewa Kibic', 'fan', ['wisla']);
  mkUser('kibic.ruch@demo.pl', 'Jan Kibic', 'fan', ['ruch']);

  // Produkty dla kibiców
  offer(palarnia, { audience: 'fans', title: 'Kawa ziarnista 1 kg', category: 'Kawa, żywność i napoje',
    description: 'Mieszanka espresso, palona co tydzień. Wysyłka w 48 h.', price: '89 zł', benefit: '-15% dla kibiców', code: 'KIBIC15' });
  offer(palarnia, { audience: 'fans', title: 'Zestaw prezentowy: 3 kawy ×250 g', category: 'Kawa, żywność i napoje',
    price: '99 zł', benefit: 'Darmowa dostawa dla kibiców', code: 'KIBICDOSTAWA' });
  offer(pizzeria, { audience: 'fans', title: 'Pizza w dzień meczu', category: 'Gastronomia',
    price: 'od 32 zł', benefit: 'Druga pizza za pół ceny w dniu meczu', code: 'MECZ50' });
  offer(kancelaria, { audience: 'fans', title: 'Rozliczenie PIT', category: 'Prawo i księgowość',
    price: '49 zł', benefit: 'Cena dla kibiców zamiast 99 zł' });
  offer(warsztat, { audience: 'fans', title: 'Wymiana opon', category: 'Motoryzacja',
    price: 'od 120 zł', benefit: '-15% na robociznę', code: 'KIBIC15' });

  // Oferty B2B — sponsor dla sponsora
  offer(palarnia, { audience: 'b2b', title: 'Kawa do biura dla firm-sponsorów', category: 'Kawa, żywność i napoje',
    description: 'Dostawy co miesiąc, ekspres w użyczeniu przy zamówieniu od 5 kg.', price: '70 zł/kg', benefit: 'Barter lub -20% dla sponsorów' });
  offer(drukarnia, { audience: 'b2b', title: 'Druk ulotek A5 — 5000 szt.', category: 'Druk i reklama',
    description: 'Dwustronnie, kreda 135 g, realizacja do 3 dni.', price: '450 zł', benefit: 'Barter lub -30% dla sponsorów' });
  offer(kancelaria, { audience: 'b2b', title: 'Księgowość przez 3 miesiące', category: 'Prawo i księgowość',
    benefit: 'Barter za kawę, druk lub catering' });
  offer(pizzeria, { audience: 'b2b', title: 'Catering na spotkanie firmowe', category: 'Gastronomia',
    description: 'Do 30 osób, z dowozem.', price: 'od 35 zł/os.', benefit: 'Barter' });

  // Potrzeby
  need(kancelaria, { title: 'Kawa do biura dla 15 osób', category: 'Kawa, żywność i napoje',
    description: 'Około 3 kg miesięcznie, najlepiej z ekspresem.', inReturn: 'Obsługa księgowa' });
  need(pizzeria, { title: 'Potrzebuję wydrukować 3000 ulotek z menu', category: 'Druk i reklama',
    description: 'Ulotki DL, dwustronne, do końca miesiąca.', inReturn: 'Catering na spotkanie firmowe' });

  db.save();
}

module.exports = { seed, REAL_SPONSORS };
