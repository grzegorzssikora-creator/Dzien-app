'use strict';
// Kluby obsługiwane przez platformę. Aby dodać kolejny klub, dopisz go tutaj.
const CLUBS = [
  { id: 'wisla', name: 'Wisła Kraków', city: 'Kraków', color: '#c8102e', accent: '#ffffff' },
  { id: 'ruch', name: 'Ruch Chorzów', city: 'Chorzów', color: '#0a3d91', accent: '#ffffff' },
];

// Poziomy sponsoringu — od najwyższego.
const TIERS = [
  'Sponsor strategiczny',
  'Oficjalny sponsor',
  'Oficjalny partner',
  'Partner biznesowy',
  'Członek klubu biznesu',
];

const CATEGORIES = [
  'Kawa, żywność i napoje',
  'Gastronomia',
  'Odzież i sport',
  'Druk i reklama',
  'Marketing i eventy',
  'IT i technologie',
  'Budownictwo i drogi',
  'Wnętrza i wykończenia',
  'Transport i logistyka',
  'Motoryzacja',
  'Prawo i księgowość',
  'Zdrowie i uroda',
  'Rozrywka i zakłady',
  'Handel',
  'Inne',
];

module.exports = { CLUBS, TIERS, CATEGORIES, CLUB_IDS: CLUBS.map((c) => c.id) };
