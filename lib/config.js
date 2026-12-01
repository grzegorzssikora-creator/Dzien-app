'use strict';
// Kluby obsługiwane przez platformę. Aby dodać kolejny klub, dopisz go tutaj.
const CLUBS = [
  { id: 'ruch', name: 'Ruch Chorzów', city: 'Chorzów', color: '#0a3d91', accent: '#ffffff' },
  { id: 'wisla', name: 'Wisła Kraków', city: 'Kraków', color: '#c8102e', accent: '#ffffff' },
];

const CATEGORIES = [
  'Druk i reklama',
  'Marketing i social media',
  'IT i strony www',
  'Gastronomia',
  'Transport i logistyka',
  'Budownictwo i remonty',
  'Motoryzacja',
  'Prawo i księgowość',
  'Zdrowie i uroda',
  'Sport i rekreacja',
  'Handel',
  'Inne',
];

module.exports = { CLUBS, CATEGORIES, CLUB_IDS: CLUBS.map((c) => c.id) };
