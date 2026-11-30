import pipa from './assets/photos/pipa.jpg';
import morro from './assets/photos/morro.jpg';
import cinema from './assets/photos/cinema.jpg';
import jantar from './assets/photos/jantar.jpg';
import show from './assets/photos/show.jpg';
import estrelas from './assets/photos/estrelas.jpg';
import cafe from './assets/photos/cafe.jpg';
import chuva from './assets/photos/chuva.jpg';
import parque from './assets/photos/parque.jpg';
import ceu from './assets/photos/ceu.jpg';
import cidade from './assets/photos/cidade.jpg';
import niver from './assets/photos/niver.jpg';

export type Who = 'a' | 'b';
export type CategoryId = 'date' | 'viagem' | 'role' | 'casa' | 'comida' | 'especial';

export interface Memory {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  place: string;
  category: CategoryId;
  photos: string[];
  ratings: Partial<Record<Who, number>>; // 1–10
  notes: Partial<Record<Who, string>>;
  fav: boolean;
}

export interface Couple {
  a: string;
  b: string;
  since: string; // YYYY-MM-DD
  me: Who;
}

export const CATEGORIES: { id: CategoryId; label: string; tint: string }[] = [
  { id: 'date', label: 'Date', tint: 'var(--pink)' },
  { id: 'viagem', label: 'Viagem', tint: 'var(--blue)' },
  { id: 'role', label: 'Rolê', tint: 'var(--purple)' },
  { id: 'casa', label: 'Em casa', tint: 'var(--orange)' },
  { id: 'comida', label: 'Comida', tint: 'var(--yellow)' },
  { id: 'especial', label: 'Especial', tint: 'var(--teal)' }
];

export const DEFAULT_COUPLE: Couple = { a: 'Mau', b: 'Amor', since: '2024-06-12', me: 'a' };

export const SAMPLE: Memory[] = [
  {
    id: 'm1', title: 'Pôr do sol em Pipa', date: '2026-01-18', place: 'Chapadão, Pipa', category: 'viagem',
    photos: [pipa, ceu], ratings: { a: 10, b: 10 },
    notes: { a: 'O céu ficou rosa do nada e a gente só ficou calado olhando.', b: 'Melhor fim de tarde da vida. Quero voltar!' }, fav: true
  },
  {
    id: 'm2', title: 'Primeiro show do ano', date: '2026-03-07', place: 'Arena das Dunas', category: 'role',
    photos: [show], ratings: { a: 9, b: 9 },
    notes: { a: 'Perdi a voz na terceira música.', b: 'Você cantando errado foi o ponto alto 😂' }, fav: false
  },
  {
    id: 'm3', title: 'Cinema de terça', date: '2026-04-14', place: 'Midway Mall', category: 'date',
    photos: [cinema], ratings: { a: 7, b: 8 },
    notes: { a: 'Filme meio fraco, pipoca excelente.', b: 'Dormi um pouquinho, confesso.' }, fav: false
  },
  {
    id: 'm4', title: 'Jantar do Dia dos Namorados', date: '2026-06-12', place: 'Ponta Negra', category: 'comida',
    photos: [jantar, cidade], ratings: { a: 10, b: 10 },
    notes: { a: 'Dois anos. Passou voando.', b: 'A sobremesa e você, nessa ordem 🤍' }, fav: true
  },
  {
    id: 'm5', title: 'Café da manhã na cama', date: '2026-07-05', place: 'Em casa', category: 'casa',
    photos: [cafe], ratings: { a: 8, b: 9 },
    notes: { a: 'Queimei a primeira torrada.', b: 'Mas acertou o café!' }, fav: false
  },
  {
    id: 'm6', title: 'Fim de tarde no Morro do Careca', date: '2026-08-23', place: 'Ponta Negra', category: 'role',
    photos: [morro], ratings: { a: 9, b: 8 },
    notes: { a: 'Água geladíssima.', b: 'Muito vento, mas valeu.' }, fav: false
  },
  {
    id: 'm7', title: 'Noite de estrelas', date: '2026-09-20', place: 'São Miguel do Gostoso', category: 'viagem',
    photos: [estrelas, ceu], ratings: { a: 10, b: 9 },
    notes: { a: 'Vimos três estrelas cadentes.', b: 'Eu vi quatro. Ganhei.' }, fav: true
  },
  {
    id: 'm8', title: 'Domingo de chuva e filme', date: '2026-10-11', place: 'Em casa', category: 'casa',
    photos: [chuva], ratings: { a: 8, b: 9 },
    notes: { a: 'Maratona inteira debaixo da coberta.', b: 'Dia perfeito pra não fazer nada.' }, fav: false
  },
  {
    id: 'm9', title: 'Piquenique no Parque das Dunas', date: '2026-10-26', place: 'Parque das Dunas', category: 'role',
    photos: [parque], ratings: { a: 8, b: 9 },
    notes: { a: 'Formigas: 1, nós: 0.', b: 'O suco de cajá salvou.' }, fav: false
  },
  {
    id: 'm10', title: 'Festa surpresa', date: '2026-11-08', place: 'Casa da família', category: 'especial',
    photos: [niver], ratings: { a: 9, b: 10 },
    notes: { a: 'Quase estraguei a surpresa duas vezes.', b: 'Eu juro que não desconfiei de nada!' }, fav: true
  },
  {
    id: 'm11', title: 'Rooftop na cidade', date: '2026-11-21', place: 'Petrópolis, Natal', category: 'date',
    photos: [cidade], ratings: { a: 9, b: 8 },
    notes: { a: 'A vista compensou o preço do drink.', b: 'Drink caro, companhia ótima.' }, fav: false
  }
];

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const parseDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
};
export const fmtDate = (d: string) => {
  const dt = parseDate(d);
  return `${dt.getDate()} de ${MONTHS[dt.getMonth()]}`;
};
export const fmtShort = (d: string) => {
  const dt = parseDate(d);
  return `${dt.getDate()} ${MONTHS[dt.getMonth()].slice(0, 3)}`;
};
export const avg = (m: Memory) => {
  const v = Object.values(m.ratings).filter((x): x is number => typeof x === 'number');
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
};
export const fmtScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
export const daysBetween = (from: string, to = new Date()) =>
  Math.max(0, Math.floor((to.getTime() - parseDate(from).getTime()) / 86400000));
