// Copies the code shared by the Mandelbrot and the Burning Ship explorer (shared/) into the pages.
//
// The pages stay single HTML files that run without a build (they are published as they are), so
// a shared file is not loaded at run time: its text is written into each page between two marker
// lines, indented like the opening marker:
//
//   // BEGIN shared/help.js (generated: edit shared/help.js, then npm run build:shared)
//   ...
//   // END shared/help.js
//
// In CSS the markers are /* ... */ comments. Edit the file in shared/, never the copy in a page.
//
// Usage: npm run build:shared            rewrite the pages
//        npm run build:shared -- --check  only report pages that are out of date (exit 1)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['mandelbrot/index.html', 'burningship/index.html'];
const check = process.argv.includes('--check');
const BEGIN = /^([ \t]*)(\/\/|\/\*) BEGIN (shared\/\S+)/;
const END = /^[ \t]*(\/\/|\/\*) END (shared\/\S+)/;

let stale = 0;
for (const rel of PAGES) {
  const file = join(root, rel);
  const lines = readFileSync(file, 'utf8').split('\n');
  const out = [];
  const used = [];
  for (let i = 0; i < lines.length; i++) {
    const m = BEGIN.exec(lines[i]);
    if (!m) { out.push(lines[i]); continue; }
    const [, indent, , name] = m;
    let j = i + 1;
    while (j < lines.length && !END.test(lines[j])) {
      if (BEGIN.test(lines[j])) throw new Error(`${rel}:${j + 1}: ${name} is not closed before the next BEGIN`);
      j++;
    }
    if (j === lines.length || END.exec(lines[j])[2] !== name) throw new Error(`${rel}:${i + 1}: no END ${name}`);
    const body = readFileSync(join(root, name), 'utf8').replace(/\n$/, '').split('\n');
    out.push(lines[i], ...body.map((l) => (l ? indent + l : l)), lines[j]);
    used.push(name);
    i = j;
  }
  const text = out.join('\n');
  if (text === lines.join('\n')) { console.log(`${rel}: up to date (${used.join(', ') || 'no shared blocks'})`); continue; }
  stale++;
  if (check) console.log(`${rel}: OUT OF DATE`);
  else { writeFileSync(file, text); console.log(`${rel}: updated (${used.join(', ')})`); }
}
if (check && stale) process.exit(1);
