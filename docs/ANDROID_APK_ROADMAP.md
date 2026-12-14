# Camino de Raptor Engine hacia una APK Android

Estado: diseño inicial; no es todavía una versión APK ni una autorización para publicar.

## Decisión de producto

Raptor Engine seguirá siendo un único producto y un único proyecto de código fuente. No se crearán dos aplicaciones independientes ni se mantendrán dos implementaciones de sus sistemas.

La aplicación web actual seguirá siendo una forma de desarrollo, vista previa y distribución cuando resulte útil. La APK será la forma principal de ejecutar Raptor Engine en Android. Ambas salidas deberán usar los mismos módulos, interfaz, reglas de negocio, pruebas y formato de datos.

## Enfoque técnico que se evaluará

Evaluar Capacitor como contenedor Android de la aplicación web existente. La APK debe incluir localmente los recursos web necesarios para arrancar; no debe cargar la interfaz desde GitHub Pages ni depender de una conexión inicial.

No reescribir el núcleo en Kotlin ni duplicar editor, proyectos, historial, aprendizaje o almacenamiento. Añadir solo la capa Android mínima que aporte capacidades realmente necesarias.

La versión exacta de Capacitor se seleccionará después de comprobar compatibilidad con el proyecto, Node, Gradle y el Android 10 del dispositivo de referencia. No actualizar dependencias a ciegas.

## Requisitos obligatorios

1. Arranque en frío sin Internet, incluso después de forzar el cierre y reiniciar el teléfono.
2. Interfaz, módulos y recursos esenciales incluidos dentro de la APK.
3. Mismos módulos funcionales y mismas pruebas para la web y Android.
4. Persistencia local de proyectos, archivos, versiones, historial y memoria.
5. Actualizar la APK sin borrar ni reinicializar los datos del usuario.
6. No depender del Service Worker para el arranque offline de la APK. El Service Worker seguirá siendo relevante para la salida web.
7. Conexión externa opcional: las funciones locales esenciales deben operar sin red y el consumo de datos debe mantenerse bajo control.
8. No solicitar permisos Android que no sean necesarios.
9. Construcción reproducible de APK mediante GitHub Actions, para no exigir PC ni Android Studio al usuario.
10. No publicar ni distribuir una APK hasta superar pruebas reales en el Galaxy A05.

## Punto crítico: identidad y migración del almacenamiento

La PWA de Pages y la APK de Capacitor pueden usar orígenes distintos. Por ello, no se debe asumir que la IndexedDB actual aparecerá automáticamente dentro de la APK.

Antes de cambiar el almacenamiento o instalar la APK como sustituta, diseñar y probar una migración verificable desde la aplicación web. Debe conservar proyectos, archivos, versiones, historial y memoria; validar integridad; rechazar datos incompletos o dañados; y no borrar el origen hasta que la importación haya sido verificada por completo.

Investigar si el permiso de almacenamiento persistente de IndexedDB funciona de forma fiable en el WebView de Android elegido. Si no basta para las garantías necesarias, comparar una solución nativa de almacenamiento con el mínimo cambio posible y sin mantener dos almacenes maestros.

## Pruebas de aceptación Android

- Instalación limpia y primer arranque en modo avión.
- Forzar cierre y volver a abrir en modo avión.
- Reiniciar el teléfono y abrir en modo avión.
- Crear, editar, versionar, cerrar y reabrir proyectos.
- Actualizar la APK conservando los datos.
- Importar una copia/migración y verificar contenido, versiones e historial.
- Simular una actualización interrumpida y comprobar que los datos siguen protegidos.
- Comprobar navegación, teclado, áreas seguras, gestos, rendimiento y consumo de memoria en el Galaxy A05.
- Comprobar que las funciones que requieren Internet fallan de forma clara sin bloquear las funciones locales.

## Forma de trabajo

- Esta rama parte de la línea v0.3.3 y sirve para preparar la evolución Android.
- No modificar `main`, fusionar ramas ni desplegar producción.
- No introducir todavía código nativo, dependencias ni cambios de almacenamiento hasta completar la inspección de la arquitectura y definir la migración.
- Mantener intacta la versión web funcional durante la preparación.
- Cada cambio posterior debe tener pruebas automatizadas y una APK de prueba instalable generada en CI.
- La APK inicial será de prueba, no una publicación comercial ni una declaración de estabilidad.

## Criterio de éxito

El usuario percibe un solo Raptor Engine. La APK arranca sin Internet, conserva de forma fiable el trabajo y recibe actualizaciones sin perder datos. La salida web no mantiene una implementación paralela: comparte el mismo código y los mismos sistemas.
