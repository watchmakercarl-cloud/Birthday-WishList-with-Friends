import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** Writes sw.js (offline app shell) and _headers (Cloudflare Pages security headers). */
function siteFiles(supabaseUrl: string): Plugin {
  return {
    name: 'little-wishes-site-files',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter((name) => /\.(js|css|woff2)$/.test(name))
        // Browsers choose which font subsets they need; only pre-load Latin.
        .filter((name) => !name.endsWith('.woff2') || /-latin-[^e]/.test(name))
        .map((name) => `/${name}`);
      const shell = ['/', '/manifest.webmanifest', '/icons/icon-192.png', ...assets];
      const version = createHash('sha256').update(JSON.stringify(shell) + Date.now()).digest('hex').slice(0, 12);

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = 'little-wishes-${version}';
const SHELL = ${JSON.stringify(shell)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Only the app's own files are cached. Wishes and accounts always come live
// from the database, so nothing private is stored here.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')));
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
});
`,
      });

      const connect = supabaseUrl ? ` ${new URL(supabaseUrl).origin}` : '';
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: `/*
  Content-Security-Policy: default-src 'self'; connect-src 'self'${connect}; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  Referrer-Policy: same-origin
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/sw.js
  Cache-Control: no-cache
`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), siteFiles(env.VITE_SUPABASE_URL ?? '')],
    build: { assetsInlineLimit: 0 },
  };
});
