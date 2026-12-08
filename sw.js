// Service worker: permite instalar la app y abrirla sin conexión.
//
// · Al instalarse guarda el "cascarón" completo: la página y todos sus archivos (la lista viene en
//   precache.json, que arma la compilación). Así la app abre sin señal desde la primera visita.
// · Nunca guarda ni intercepta llamadas al servidor (otro origen, o métodos que no son GET): los
//   datos siempre vienen frescos de Supabase o del último estado que guardó la propia app.
const CACHE = 'kuska-cascaron-v3'
// La app puede vivir en la raíz o en una carpeta: el "cascarón" es la página de inicio de su alcance.
const INICIO = self.registration.scope
// Al buscar una copia guardada no importa con qué cabeceras se pidió: un mismo archivo lo pide a
// veces la página (con 'Origin') y a veces este guion (sin ella), y el servidor responde 'Vary'.
const SIN_VARIAR = { ignoreVary: true }

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      // La página de inicio primero: con ella sola la app ya abre.
      await cache.add(new Request(INICIO, { cache: 'reload' }))
      try {
        const lista = await (await fetch(new URL('precache.json', INICIO), { cache: 'no-store' })).json()
        // Uno por uno: si un archivo falla, los demás se guardan igual.
        await Promise.all(lista.map((ruta) => cache.add(new URL(ruta, INICIO).href).catch(() => undefined)))
      } catch {
        // Sin lista (por ejemplo, sin señal a mitad de la instalación): los archivos se irán
        // guardando a medida que se usen.
      }
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request
  const url = new URL(pedido.url)
  if (pedido.method !== 'GET' || url.origin !== self.location.origin) return
  // El mapa propio (mapa/lima.pmtiles) se lee por partes (Range): esas respuestas no se pueden
  // guardar y una copia entera no sirve. Va siempre directo a la red, igual que sus letras.
  if (url.pathname.includes('/mapa/')) return

  // Páginas: primero la red (para tener siempre la última versión); sin señal, la copia guardada.
  if (pedido.mode === 'navigate') {
    evento.respondWith(
      fetch(pedido)
        .then((respuesta) => {
          // En GitHub Pages las direcciones internas responden 404 con la app dentro: sirve igual.
          const copia = respuesta.clone()
          if (respuesta.ok) caches.open(CACHE).then((c) => c.put(INICIO, copia))
          return respuesta
        })
        .catch(() => caches.match(INICIO, SIN_VARIAR).then((guardada) => guardada ?? Response.error())),
    )
    return
  }

  // Archivos de la app (llevan una huella en el nombre, así que no cambian): primero la copia.
  evento.respondWith(
    caches.match(pedido, SIN_VARIAR).then(
      (guardada) =>
        guardada ??
        fetch(pedido).then((respuesta) => {
          if (respuesta.ok) {
            const copia = respuesta.clone()
            caches.open(CACHE).then((c) => c.put(pedido, copia))
          }
          return respuesta
        }),
    ),
  )
})
