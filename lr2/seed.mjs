import fs from 'node:fs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8787';

function loadToken() {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN.trim();
  if (fs.existsSync('.dev.vars')) {
    const raw = fs.readFileSync('.dev.vars', 'utf8');
    const line = raw.split(/\r?\n/).find((l) => l.startsWith('ADMIN_TOKEN='));
    if (line) return line.slice('ADMIN_TOKEN='.length).trim();
  }
  return '';
}

const token = loadToken();
if (!token) {
  console.error('ADMIN_TOKEN not found in env or .dev.vars');
  process.exit(1);
}

const meetings = [
  ['1984', 'George Orwell', '2026-09-05', 328, 1, 40],
  ['Dune', 'Frank Herbert', '2026-09-12', 688, 0, 20],
  ['Project Hail Mary', 'Andy Weir', '2026-09-19', 476, 1, 35],
  ['The Left Hand of Darkness', 'Ursula K. Le Guin', '2026-09-26', 304, 1, 25],
  ['Piranesi', 'Susanna Clarke', '2026-10-03', 272, 0, 15],
  ['Fahrenheit 451', 'Ray Bradbury', '2026-10-10', 194, 1, 30],
  ['Brave New World', 'Aldous Huxley', '2026-10-17', 268, 0, 18],
  ['Klara and the Sun', 'Kazuo Ishiguro', '2026-10-24', 307, 1, 28],
  ['Solaris', 'Stanisław Lem', '2026-10-31', 204, 0, 16],
  ['The Martian', 'Andy Weir', '2026-11-07', 369, 1, 45],
  ['Neuromancer', 'William Gibson', '2026-11-14', 271, 1, 32],
  ['Slaughterhouse-Five', 'Kurt Vonnegut', '2026-11-21', 275, 0, 22],
  ['Crime and Punishment', 'Fyodor Dostoevsky', '2026-11-28', 671, 0, 14],
  ['The Master and Margarita', 'Mikhail Bulgakov', '2026-12-05', 395, 1, 38],
  ['A Canticle for Leibowitz', 'Walter M. Miller Jr.', '2026-12-12', 334, 0, 12],
  ['Hyperion', 'Dan Simmons', '2026-12-19', 482, 1, 30],
  ['Ubik', 'Philip K. Dick', '2026-12-26', 202, 1, 24],
  ['The Name of the Rose', 'Umberto Eco', '2027-01-09', 536, 0, 16],
  ['Invisible Cities', 'Italo Calvino', '2027-01-16', 165, 1, 26],
  ['The Dispossessed', 'Ursula K. Le Guin', '2027-01-23', 387, 1, 34],
];

for (const [book_title, author, meets_on, pages, online, seats] of meetings) {
  const res = await fetch(`${BASE_URL}/meetings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ book_title, author, meets_on, pages, online, seats }),
  });
  const text = await res.text();
  console.log(res.status, book_title, text);
  if (res.status !== 201) process.exit(1);
}