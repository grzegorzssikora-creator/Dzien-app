// Zmyślone dane startowe. Prawdziwe wczytuje się z pliku start.json w katalogu danych na serwerze (nigdy z repozytorium).
const N = 'ABCDEFGH', C = ['#c0322b', '#2e7d32', '#7b8087', '#22262b', '#8e1f2f', '#c98a12', '#7a9e35', '#5a3a2e'], W = [1, 2, 3, 4, 5];
export let manager = 'Kierownik';
// imię, login, kolor, rotacja, godziny tygodniowo, stały gabinet
export let people = [...N].map((x, i) => [`Osoba ${x}`, `osoba.${x.toLowerCase()}`, C[i], 'daily', 40, '']);
export let rooms = ['1', '2', '3', '4'].map(r => [r, '#2e7d32']);
export let template = rooms.flatMap(([r]) => [[r, 'R', W, '7-15'], [r, 'P', W, '12-20']]);
export let shifts = [11, 12, 13, 14, 15, 18, 19, 20, 21, 22].flatMap((d, i) => rooms.flatMap(([room], k) => ['R', 'P'].map((slot, j) => ({ date: `2027-01-${d}`, room, slot, who: people[2 * k + (i + j) % 2][0], h: j ? '12-20' : '7-15', full: 0, note: '' }))));
export const mins = h => h.split('-').map(t => { const [a, b = 0] = t.split(':').map(Number); return a * 60 + b; });
export function fill(d) { ({ manager = manager, people, rooms, template, shifts } = d); }
