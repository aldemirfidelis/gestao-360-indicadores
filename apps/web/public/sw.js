/* Service Worker do Gestão 360 (PWA + Web Push)
 * - Habilita a instalacao como app (Android/Chrome/Edge e iOS via "Adicionar a Tela de Inicio").
 * - Recebe Web Push e exibe notificacoes nativas (Android e iOS 16.4+ instalado).
 * - Mantem-se conservador: NAO faz cache de API/auth; apenas um fallback offline para navegacao.
 */
const OFFLINE_FALLBACK = `
<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Sem conexão — Gestão 360</title>
<style>
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);box-sizing:border-box;background:#f6f8fb;color:#182044;font:16px system-ui,sans-serif;text-align:center}
main{max-width:24rem;padding:24px}h1{font-size:1.75rem;margin:0}p{color:#566078;line-height:1.5}
a{display:inline-flex;align-items:center;min-height:44px;margin-top:8px;padding:0 16px;border-radius:12px;background:#3935a8;color:white;text-decoration:none;font-weight:600}
@media(prefers-color-scheme:dark){body{background:#0c101b;color:#f5f7ff}p{color:#b7c1d7}}
</style></head>
<body><main><h1>Sem conexão</h1><p>Conecte-se para abrir esta página e atualizar os dados do Gestão 360.</p>
<a href="">Tentar novamente</a></main></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.mode !== 'navigate' || req.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(req).catch(
      () => new Response(OFFLINE_FALLBACK, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      }),
    ),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { title: 'Gestão 360', body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'Gestão 360';
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    tag: payload.tag || 'g360-notification',
    renotify: Boolean(payload.tag),
    data: { ...(payload.data || {}), url: payload.link || payload.url || payload.data?.url || '/meu-dia' },
    vibrate: [80, 40, 80],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

function localDestination(value) {
  try {
    const url = new URL(value || '/meu-dia', self.location.origin);
    if (url.origin === self.location.origin && !url.username && !url.password &&
        url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return url;
  } catch { /* usa a página inicial */ }
  return new URL('/meu-dia', self.location.origin);
}

function surface(path) {
  if (path === '/platform-admin' || path.startsWith('/platform-admin/')) return 'admin';
  return path === '/totem' ? 'totem' : 'company';
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = localDestination(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const exact = windows.find((client) => client.url === target.href);
    if (exact) return exact.focus();
    const matching = windows.find((client) => surface(new URL(client.url).pathname) === surface(target.pathname));
    if (matching) {
      try {
        const handled = await matching.navigate(target.href);
        if (handled) return handled.focus();
      } catch { /* abre uma janela se a anterior já tiver sido fechada */ }
    }
    return self.clients.openWindow(target.href);
  })());
});
