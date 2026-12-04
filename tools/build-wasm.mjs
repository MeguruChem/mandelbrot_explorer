// Builds the WebAssembly kernels and embeds them (base64) in the pages:
//   wasm/mandel.ts   -> mandelbrot/index.html   (WASM_SIMD_B64, WASM_B64)
//   wasm/absfrac.ts  -> burningship/index.html  (ABS_SIMD_B64, ABS_B64)
//
// Two builds are made from each source:
//   - SIMD build (128-bit SIMD, two pixels per instruction)
//   - scalar build (the SIMD section removed), for browsers without wasm SIMD
// Usage: npm install && npm run build:wasm
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'wasm', 'build');
mkdirSync(out, { recursive: true });
const asc = join(root, 'node_modules', '.bin', 'asc');
const common = ['-O3', '--noAssert', '--runtime', 'stub'];

const targets = [
  // scalar variant of mandel.ts: drop everything from the SIMD marker up to inMain()
  { name: 'mandel', page: 'mandelbrot/index.html', simdVar: 'WASM_SIMD_B64', scalarVar: 'WASM_B64', start: '// ===================== SIMD', end: 'function inMain' },
  // scalar variant of absfrac.ts: drop the section between the SIMD markers
  { name: 'absfrac', page: 'burningship/index.html', simdVar: 'ABS_SIMD_B64', scalarVar: 'ABS_B64', start: '// ===================== SIMD', end: '// ===================== end SIMD' },
];

for (const t of targets) {
  const src = join(root, 'wasm', `${t.name}.ts`);
  const full = readFileSync(src, 'utf8');
  const a = full.indexOf(t.start), b = full.indexOf(t.end);
  if (a < 0 || b < 0) throw new Error(`SIMD section markers not found in wasm/${t.name}.ts`);
  const scalarSrc = join(out, `${t.name}_nosimd.ts`);
  writeFileSync(scalarSrc, full.slice(0, a) + full.slice(b));
  execFileSync(asc, [src, ...common, '--enable', 'simd', '-o', join(out, `${t.name}_simd.wasm`)], { stdio: 'inherit' });
  execFileSync(asc, [scalarSrc, ...common, '-o', join(out, `${t.name}.wasm`)], { stdio: 'inherit' });

  const page = join(root, t.page);
  let html = readFileSync(page, 'utf8');
  for (const [name, file] of [[t.scalarVar, `${t.name}.wasm`], [t.simdVar, `${t.name}_simd.wasm`]]) {
    const b64 = readFileSync(join(out, file)).toString('base64');
    const re = new RegExp(`const ${name} = "[^"]*";`);
    if (!re.test(html)) throw new Error(`${name} not found in ${t.page}`);
    html = html.replace(re, `const ${name} = "${b64}";`);
    console.log(`${t.page} ${name}: ${file} (${Buffer.from(b64, 'base64').length} bytes)`);
  }
  writeFileSync(page, html);
}
