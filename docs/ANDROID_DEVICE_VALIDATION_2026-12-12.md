# Registro de validación Android — Raptor Engine v0.3.3 — 12 de diciembre de 2026

## 1. Autodiagnóstico en el dispositivo

El usuario ejecutó el autodiagnóstico desde la aplicación instalada en su Android el 12/12/2026 a las 16:33 UTC.

| Indicador | Resultado |
|---|---:|
| Pruebas superadas | **122** |
| Pruebas fallidas | **0** |
| Avisos | **0** |
| No comprobadas por el autodiagnóstico | **0** |

Datos del entorno comunicados por la aplicación:
- Raptor Engine v0.3.3.
- Android 10; Chrome 158.
- Service Worker activo; aplicación instalada.
- Almacenamiento persistente concedido.
- Persistencia entre sesiones confirmada.
- Service Worker activo, de esta versión y con caché completa: `oc-dev-0.3.3-r21`, 29 archivos.
- Sin cachés Raptor antiguas del mismo ámbito.
- La base principal fue restaurada después de las pruebas y la base temporal de esta ejecución fue eliminada.

Las 122 pruebas cubren, entre otras áreas, integridad de datos, atomicidad de IndexedDB, recuperación, migraciones, aislamiento entre proyectos, protección de rutas, análisis seguro, aprendizaje y validación/verificación de ZIP. Todas las comprobaciones ejecutadas terminaron correctamente.

## 2. Validación manual de instalación

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Abrir la dirección raíz desde Chrome normal | Superada | Confirmación directa del usuario. |
| Iniciar Raptor Engine en modo aplicación | Superada | Confirmación directa del usuario. |
| Cerrar y volver a abrir desde el icono | Superada | Confirmación directa del usuario. |

Dirección utilizada: `https://work-raptor-core-local-coord.raptor-engine-preview.pages.dev/`.

Esto confirma que la PWA abre y vuelve a iniciar correctamente en el teléfono. No demuestra por sí solo que cada recurso del dispositivo corresponda a un SHA concreto de Git.

## 3. Pruebas manuales previas

El usuario informó que ya había probado el funcionamiento real sin conexión antes de esta sesión. No se repitió. Se conserva como prueba manual previa comunicada por el usuario, pero no como comprobación nueva de esta ejecución ni como resultado del autodiagnóstico actual.

También existen pruebas previas de persistencia entre sesiones y de copia/recuperación ZIP. En esta ejecución, el autodiagnóstico volvió a comprobar la persistencia y generó/autoverificó un ZIP, pero su estado fue **generada, no confirmada**. Para confirmar una copia descargada en el almacenamiento del teléfono se debe usar la función de verificar copia guardada.

## 4. Alcance de las pruebas simultáneas

La prueba de dos pestañas simultáneas queda **fuera del alcance de aceptación del uso previsto por decisión expresa del usuario**, que utilizará Raptor Engine desde una sola instancia. No se registra como superada ni como fallo: se clasifica como no aplicable al escenario de uso acordado.

## 5. Comprobaciones manuales restantes

1. Revisión visual y táctil de las pantallas principales en el Galaxy A05: tamaños, controles, desplazamiento, teclado y navegación.
2. Confirmar mediante la función **Verificar copia guardada** que un ZIP descargado existe realmente en el almacenamiento y puede verificarse desde allí.
3. Comparar los recursos exactos de la caché del dispositivo con los recursos del build/preview correspondiente, si se necesita certificar la correspondencia exacta entre instalación y commit.

El usuario ya informó una prueba offline manual previa; no se solicita repetirla ahora. El autodiagnóstico actual indica correctamente que no puede verificar por sí mismo el modo avión y la reapertura offline.

Las pruebas de almacenamiento realmente lleno y de apagado físico durante una escritura no se consideran requisitos para el uso normal y no se recomienda provocarlas con datos valiosos. El autodiagnóstico sí prueba fallos de escritura simulados y recuperación transaccional.

La sincronización remota y Git no están implementados/activados en este alcance; no son pruebas fallidas.

## 6. Estado y límites

- Autodiagnóstico de v0.3.3: **122/122, cero fallos y cero avisos**.
- Instalación y reapertura de la PWA: confirmadas en el dispositivo.
- Prueba offline: reportada como realizada anteriormente; no repetida en esta sesión.
- Dos pestañas: no aplicable al escenario individual acordado.
- No se borraron datos ni se desinstaló la aplicación.
- No se modificó `main`.
- La PR #39 permanece en borrador y sin fusionar.
- Estos resultados respaldan la estabilidad de las funciones probadas, pero no equivalen todavía a una certificación completa de todos los aspectos visuales, de descarga de copias o de correspondencia exacta del build.

## 7. Declaración de estabilidad — v0.3.3

**Decisión:** se declara Raptor Engine v0.3.3 como **versión estable para uso individual en Android**, con fecha 12 de diciembre de 2026.

La decisión se basa en:
- Autodiagnóstico del dispositivo: 122/122 pruebas superadas, 0 fallidas, 0 avisos y 0 no comprobadas.
- PWA instalada: apertura desde Chrome, inicio en modo aplicación y cierre/reapertura desde el icono confirmados por el usuario en su Galaxy A05.
- Persistencia entre sesiones, almacenamiento persistente, integridad, transacciones, recuperación y flujos de ZIP cubiertos por las pruebas disponibles.
- Funcionamiento offline real comunicado por el usuario en una prueba manual anterior.

### Alcance de la declaración

La estabilidad se declara para el escenario probado y previsto: **uso individual desde una sola instancia en el dispositivo Android del usuario**. No se exige la prueba de dos pestañas simultáneas para este escenario.

Esta declaración no certifica:
- Compatibilidad universal con todos los teléfonos o navegadores.
- Que el ZIP generado en el autodiagnóstico haya quedado descargado en el almacenamiento del teléfono; la ejecución indicó «generada, no confirmada».
- Correspondencia criptográfica de cada recurso instalado con un commit específico.
- Comportamiento ante almacenamiento físico completamente lleno o apagado del teléfono durante una escritura.
- Sincronización remota, colaboración entre dispositivos o Git, que no forman parte de las funciones implementadas y validadas en este alcance.
- Una auditoría visual/táctil exhaustiva de todas las pantallas.

### Política de conservación

- La versión v0.3.3 se conserva como referencia estable.
- Los cambios futuros deben desarrollarse en ramas/versiones posteriores y no degradar silenciosamente esta referencia.
- Cualquier corrección de seguridad o integridad que afecte a v0.3.3 deberá documentarse y validarse antes de sustituirla.
- Esta declaración no autoriza fusionar la PR #39 ni modificar `main`. La integración se revisará y autorizará por separado.

**Estado:** ESTABLE — uso individual en Android, dentro del alcance y las limitaciones aquí descritos.
