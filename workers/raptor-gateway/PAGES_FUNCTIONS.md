# Adaptación para Cloudflare Pages Functions

Esta variante conserva el Worker original y añade una ruta same-origin para que la PWA y la API vivan bajo el mismo dominio. Es una candidata aislada: no está desplegada, no tiene endpoint activo y no contiene claves reales.

## Diseño

- La PWA estática se sirve normalmente y no exige iniciar sesión para trabajar sin conexión.
- Solo `/api/*` pasa por `functions/api/_middleware.js` y Cloudflare Access.
- El middleware valida el JWT con el plugin oficial `@cloudflare/pages-plugin-cloudflare-access` usando el dominio del equipo y el Audience Tag de la aplicación.
- Antes de invocar al plugin, el middleware valida la configuración de forma estricta y falla cerrado con 503 si falta o es inválida: `ACCESS_TEAM_DOMAIN` (solo origen HTTPS, sin ruta, credenciales, parámetros ni fragmento), `ACCESS_AUD` (exactamente 64 caracteres hexadecimales en minúscula, sin normalizar: el plugin compara la audiencia de forma exacta), `ALLOWED_ORIGIN` (origen HTTPS exacto, sin barra final) y `AUTHORIZED_EMAIL` (correo con formato válido y sin espacios al principio ni al final; no se recorta). Solo `ACCESS_TEAM_DOMAIN` se normaliza, quitando una barra final opcional; el resto se usa tal como se recibe.
- El plugin responde con una redirección 302 al login de Access cuando falta el JWT o este no se puede verificar. Además, el middleware exige que el JWT traiga audiencia, emisor y caducidad futura de esta aplicación (403 si falta alguno o si ya expiró), porque el plugin solo comprueba esos campos cuando están presentes y su comprobación de expiración no trata `exp=0` como un valor expirado.
- `functions/api/consult.js` entrega la petición a `pages-gateway.js`, que toma el correo únicamente del payload JWT ya validado por el plugin.
- El adaptador reutiliza el gateway original: validación de tarea/proveedor, límites, redacción, endpoints fijos y claves exclusivamente del servidor.
- La petición usa `/api/consult` en el mismo origen. No necesita CORS entre dominios ni cookies de terceros.

## Variables y secretos que se configurarán solo en Cloudflare, después de aprobar el despliegue

Variables no secretas:
- `ACCESS_TEAM_DOMAIN`: dominio HTTPS del equipo, por ejemplo `https://equipo.cloudflareaccess.com`.
- `ACCESS_AUD`: Audience Tag de la aplicación Access que protege la ruta API.
- `AUTHORIZED_EMAIL`: único correo permitido por la lógica de Raptor.
- `ALLOWED_ORIGIN`: origen HTTPS exacto del proyecto Pages, sin ruta ni barra final.
- `OPENAI_MODEL`, `CLAUDE_MODEL`, `DEEPSEEK_MODEL`: modelos elegidos en el servidor.

Secrets:
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `DEEPSEEK_API_KEY`

No añadir estos valores a Git, a archivos `.env` o `.dev.vars`, al navegador, a IndexedDB ni al Service Worker.

## Preparar Pages

- Conectar Cloudflare Pages al repositorio y seleccionar únicamente la rama candidata `work/raptor-pages-gateway-v2-2026-12-11`.
- Directorio raíz: repositorio.
- Comando de compilación: `npm run pages:build`.
- Directorio de salida: `dist`.
- Las Functions deben permanecer en el directorio raíz `functions/`, no dentro de `dist/`.
- No configurar aún dominio personalizado, DNS, Access, variables, secrets ni publicar.

## Proteger solo la API

Crear una aplicación Access self-hosted para el hostname del proyecto y el patrón de ruta `/api/*`; política Allow con OTP por correo y una sola dirección autorizada. Configurar el Audience Tag resultante en `ACCESS_AUD`. Confirmar en una prueba de preview que la solicitud a `/api/consult` llega a Pages con el JWT validado y que el plugin bloquea usuarios no autorizados.

La aplicación completa no necesita quedar detrás del login: la ruta protegida es únicamente la API. Si la configuración de Access del plan no permite proteger el patrón de ruta con la granularidad esperada, detenerse y revisar antes de desplegar.

## Pruebas y límites pendientes

- `npm run check` y `npm test` cubren la lógica local y el adaptador con identidad simulada, y `tests/pages-access-middleware.test.js` ejecuta el `_middleware.js` real, el plugin oficial real (verificación RS256) y `consult.js` real con JWT firmados por una clave de prueba. Simulan solo la red: `/cdn-cgi/access/certs` y el proveedor de IA. No prueban el servicio real de Access, la política de Access ni la cuenta de Cloudflare.
- Antes de habilitar consultas reales faltan prueba de OTP desde Chrome Android, verificación del JWT en un preview, prueba de sesión expirada, límites persistentes de abuso/rate limit y revisión de costes/cuotas.
- No se han realizado llamadas reales a proveedores ni pruebas físicas en Android.
- La PWA sigue siendo local-first; la colaboración externa requiere conexión y consentimiento explícito en cada consulta.

## Construcción local

`npm run pages:build` copia los recursos estáticos a `dist/`. Cloudflare Pages detecta las Functions desde `functions/` en la raíz del repositorio.
