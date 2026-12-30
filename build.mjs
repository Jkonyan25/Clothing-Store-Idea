/* Builds the static site into docs/, which GitHub Pages serves as is.
   With EMULATORS=1 it builds a local test copy into .test-site/ instead. */
import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import site from './site.config.mjs';
import { renderPages } from './src/pages.mjs';

const dev = process.env.EMULATORS === '1';
const out = dev ? '.test-site' : 'docs';
const firebase = dev
  ? { apiKey: 'demo-key', authDomain: 'demo-store.firebaseapp.com', projectId: 'demo-store', appId: 'demo' }
  : JSON.parse(await readFile('firebase.web.json', 'utf8'));

await mkdir(`${out}/assets`, { recursive: true });
const version = async (file) => `${file}?v=${createHash('sha256').update(await readFile(`${out}/${file}`)).digest('hex').slice(0, 8)}`;

await build({
  entryPoints: { site: 'src/js/site.js', account: 'src/js/account.js', guard: 'src/js/guard.js', styles: 'src/css/styles.css' },
  bundle: true, minify: true, format: 'esm', target: ['es2022', 'safari16.4'],
  outdir: `${out}/assets`, assetNames: '[name]',
  loader: { '.woff2': 'file' }, legalComments: 'none',
  define: {
    __SITE__: JSON.stringify({
      brand: site.brand, url: dev ? 'http://127.0.0.1:4173/' : site.url,
      contact: site.contact, products: site.products, colors: site.colors, sizes: site.sizes,
      firebase, emulators: dev
    })
  }
});
await cp('src/favicon.svg', `${out}/assets/favicon.svg`);
const assets = {
  site: await version('assets/site.js'),
  account: await version('assets/account.js'),
  guard: await version('assets/guard.js'),
  css: await version('assets/styles.css'),
  font: 'assets/archivo-latin-wdth-normal.woff2'
};

/* Photos: resized, converted to WebP and stripped of camera metadata. */
const photos = {};
const names = (await readdir('src/photos')).filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
for (const name of names) {
  const match = /^([a-z]+)-([a-z]+)-\d+\./i.exec(name);
  if (!match) { console.warn(`Skipped ${name}: name it like tee-black-1.png`); continue; }
  const input = await sharp(path.join('src/photos', name)).rotate().png().toBuffer();
  const { width, height } = await sharp(input).metadata();
  const widths = [...new Set([480, 960, 1600].map((w) => Math.min(w, width)))];
  const base = `assets/${path.parse(name).name.toLowerCase()}`;
  const urls = await Promise.all(widths.map(async (w) => {
    await sharp(input).resize(w).webp({ quality: 82, alphaQuality: 90 }).toFile(`${out}/${base}-${w}.webp`);
    return version(`${base}-${w}.webp`);
  }));
  (photos[`${match[1]}-${match[2]}`.toLowerCase()] ??= []).push({
    src: urls.at(-1), srcset: urls.map((u, i) => `${u} ${widths[i]}w`).join(', '), width, height
  });
}
for (const p of site.products) for (const c of site.colors) {
  if (!photos[`${p.id}-${c.id}`]) throw new Error(`Missing photo: src/photos/${p.id}-${c.id}-1.png`);
}

const connect = dev
  ? ['http://127.0.0.1:9099', 'http://127.0.0.1:8080', 'https://api.pwnedpasswords.com']
  : ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com', 'https://api.pwnedpasswords.com'];
const pages = renderPages({ site, assets, photos, accountsOn: Boolean(firebase), connect, dev });
await Promise.all(Object.entries(pages).map(([file, html]) => writeFile(`${out}/${file}`, html)));
await writeFile(`${out}/.nojekyll`, '');
if (!dev) {
  const urls = ['', ...site.products.map((p) => `${p.id}.html`), 'privacy.html'];
  await writeFile(`${out}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${site.url}sitemap.xml\n`);
  await writeFile(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${site.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
}
console.log(`Built ${Object.keys(pages).length} pages into ${out}/ (accounts ${firebase ? 'on' : 'off'}, ${names.length} photos)`);
