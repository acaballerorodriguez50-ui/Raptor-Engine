# Raptor Gateway (preparación local)

Este directorio contiene el Worker de pasarela para colaboración externa de Raptor Engine. No está desplegado ni conectado a una cuenta Cloudflare.

## Seguridad prevista

- Cloudflare Access debe proteger directamente el hostname/ruta del Worker con una política Allow limitada al correo autorizado.
- El Worker vuelve a comprobar la identidad con ctx.access.getIdentity() y compara el correo con AUTHORIZED_EMAIL.
- ALLOWED_ORIGIN debe ser el origen HTTPS exacto de la PWA.
- Las claves son Worker Secrets: OPENAI_API_KEY, ANTHROPIC_API_KEY y DEEPSEEK_API_KEY.
- Los nombres de modelos son configuración no secreta: OPENAI_MODEL, CLAUDE_MODEL y DEEPSEEK_MODEL.
- El cliente solo puede seleccionar proveedores de una ruta predefinida. No puede suministrar URLs ni endpoints.
- El Worker limita tamaño, roles, tarea, proveedor, respuesta y tiempo de espera. No registra cuerpos ni credenciales.

## Contrato HTTP

POST /api/consult con JSON { task, provider, messages }. La respuesta normalizada es { provider, content }. Los errores no devuelven cuerpos de proveedores ni claves.

## Pruebas

Las pruebas node --test tests/raptor-gateway.test.js usan un transporte HTTP simulado. No requieren claves, correo real ni cuenta Cloudflare.

## Pendiente antes de cualquier despliegue

1. Confirmar dominio/origen HTTPS que alojará la PWA y que puede usarse para la aplicación Access.
2. Configurar Access OTP con una sola dirección autorizada y política Allow explícita.
3. Comprobar que Access protege la ruta exacta del Worker y que ctx.access está disponible en esa invocación.
4. Configurar ALLOWED_ORIGIN, AUTHORIZED_EMAIL, modelos y secretos solo en el entorno Cloudflare.
5. Verificar CORS/preflight y sesión Access desde Chrome Android. No asumir que una sesión Access en dominio distinto se enviará automáticamente con fetch.
6. Establecer y probar límites de abuso/rate limit antes de habilitar tráfico real.
7. Solo entonces conectar el endpoint en la PWA y realizar una consulta de prueba con información no sensible.

No crear .dev.vars, .env, secretos, recursos, DNS, Access apps ni despliegues desde este cambio.
