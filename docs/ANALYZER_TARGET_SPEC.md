# Especificación objetivo del analizador de Raptor Engine

Estado: propuesta técnica aprobada para orientar el trabajo; todavía no implementada.
Alcance: documentación de diseño. No modifica el analizador, el coordinador, el editor ni el almacenamiento.
Rama de trabajo: `work/raptor-integration-hardening-2026-12-13`. No aplicar a `main` ni a producción sin autorización expresa.

## 1. Propósito

El analizador debe ser el motor de observación técnica de Raptor Engine: inspecciona proyectos y entrega hallazgos verificables al asistente, al diagnóstico y al flujo de reparación. No debe convertirse en un compilador universal ni ejecutar código del proyecto durante el análisis estático.

Principios:
- Resultados basados en evidencia, ubicación y reglas identificables.
- Diferenciar error confirmado, riesgo probable, recomendación e información.
- No modificar archivos, ejecutar reparaciones ni aprender reglas automáticamente.
- Conservar el coordinador `project-analysis.js` y los servicios existentes siempre que sea posible.
- Procesamiento local, offline y limitado en memoria/CPU; cancelable y con límites explícitos.
- Herramientas de análisis reemplazables y cargadas localmente; no depender de CDN en tiempo de ejecución.
- Los lenguajes sin analizador especializado deben declararse como análisis parcial, nunca presentarse como cobertura completa.

## 2. Qué se recupera del Asistente de Código 3

El archivo original `Asistente de Codigo3.html` (23 687 bytes) fue recuperado desde la Biblioteca. Se confirma que contiene:
- Editor con pestañas y varios archivos.
- Detección de lenguaje por extensión para JavaScript, HTML/CSS, Python, TypeScript, C#, Java, C++, GDScript, Lua y SQL.
- Comprobación manual de llaves/paréntesis/corchetes.
- Análisis sintáctico de JavaScript mediante Acorn 8.11.3, cargado desde CDN.
- Solicitudes a IA para analizar, explicar, generar y reparar.
- Contexto multarchivo limitado al archivo actual y fragmentos de otros archivos.
- Prueba conjunta HTML/CSS/JS en iframe con captura de errores de ejecución y FPS.
- Comparación visual de propuesta antes de aceptarla, historial y lecciones aprobadas.
- Copia de seguridad e importación acumulativa de archivos, historial y lecciones.

Limitaciones observadas:
- Acorn solo cubre JavaScript en la comprobación local; no equivale a soporte sintáctico para todos los lenguajes del selector.
- La revisión de llaves es heurística y no sustituye parsers.
- La IA realiza parte sustancial del análisis; sus respuestas no son evidencia determinista.
- La prueba en iframe es ejecución de HTML/JS, no una prueba general de cualquier proyecto.
- La combinación multarchivo solo reconoce enlaces HTML sencillos y puede omitir módulos, rutas complejas o dependencias.
- Acorn se descarga de CDN, por lo que esa función no queda garantizada offline en el archivo original.

Se reutilizarán conceptos y pruebas útiles, no se copiará el HTML monolítico ni se duplicarán su editor, historial, almacenamiento o coordinación.

## 3. Capacidades objetivo

### A. Inventario y lectura segura
- Clasificar archivos, lenguajes, formatos y tamaños.
- Detectar binarios, codificaciones inválidas, archivos vacíos y límites excedidos.
- Informar qué se analizó, qué se omitió y por qué.
- Respetar cancelación, límites de memoria y proyectos grandes.

### B. Análisis sintáctico
- Usar parsers reales para los lenguajes priorizados.
- Informar errores de sintaxis con archivo, línea, columna y fragmento.
- No afirmar que un lenguaje está cubierto si solo se aplicaron expresiones regulares.
- Mantener parser y versión identificables, con pruebas de compatibilidad.

### C. Estructura y relaciones del proyecto
- Identificar declaraciones, funciones, clases, módulos e imports cuando el parser lo permita.
- Resolver referencias locales y dependencias internas con cautela.
- Detectar imports rotos, rutas inexistentes, ciclos y archivos posiblemente no utilizados, indicando incertidumbre.
- Construir un mapa de relaciones entre archivos sin cargar innecesariamente todo el contenido en memoria.

### D. Calidad y mantenimiento
- Detectar código inaccesible o sospechoso, duplicación simple, complejidad elevada y patrones problemáticos.
- Separar reglas deterministas de heurísticas.
- Permitir reglas por lenguaje y severidad, sin inundar al usuario con avisos repetidos.

### E. Seguridad
- Señalar patrones de riesgo como ejecución dinámica, secretos incrustados, HTML inseguro, permisos excesivos y uso peligroso de datos externos.
- Explicar el contexto y el posible impacto.
- No declarar una vulnerabilidad confirmada cuando solo exista un patrón sospechoso.
- No ejecutar código ni acceder a servicios externos durante el análisis.

### F. Informe común para Raptor
Cada hallazgo debe tener, cuando corresponda:
- identificador estable de regla;
- categoría y severidad;
- archivo y rango de líneas/columnas;
- evidencia breve;
- explicación y posible impacto;
- sugerencia segura;
- confianza y tipo de comprobación (parser, regla determinista o heurística);
- referencias a otros archivos relacionados.

El informe general debe resumir cobertura, archivos analizados/omitidos, duración, límites y versiones de herramientas. El formato debe ser consumible por el asistente, diagnóstico y reparación sin acoplarse a una interfaz concreta.

## 4. Orden de implementación recomendado

Una capacidad por vez; probar y conservar una versión recuperable antes de continuar.

1. **Base fiable del análisis:** normalizar resultados, rangos de ubicación, errores de codificación, límites y cancelación. Eliminar falsos positivos evidentes sin ampliar todavía el número de reglas.
2. **JavaScript:** parser local/offline, errores sintácticos, estructura básica e imports.
3. **TypeScript/JSX:** parser compatible y diagnóstico explícito de límites.
4. **HTML, CSS y JSON:** análisis sintáctico/estructural real y referencias locales básicas.
5. **Python y GDScript:** solo cuando se disponga de parsers adecuados, ligeros y mantenibles.
6. **Relaciones de proyecto:** mapa de módulos, rutas, dependencias y referencias.
7. **Calidad y seguridad:** reglas priorizadas, evidencia y severidad.
8. **Integración:** alimentar el asistente y el flujo de reparación con hallazgos estructurados; mantener toda modificación bajo aprobación del usuario.
9. **Prueba integral y rendimiento Android:** proyectos pequeños, medianos y grandes; modo offline; cancelación; memoria; tiempo y estabilidad.

La lista de lenguajes podrá ajustarse según los proyectos reales y la disponibilidad de herramientas fiables. No añadir parsers por cantidad ni instalar paquetes pesados sin justificar su coste.

## 5. Arquitectura de integración

- `analyzer.js`: fachada estable y coordinador de analizadores por lenguaje.
- Adaptadores por lenguaje: parser, reglas y extracción estructural aislados.
- Normalizador común: transforma resultados de herramientas en hallazgos de Raptor.
- `project-analysis.js`: conserva la coordinación por proyecto/versión, caché, cancelación y protección contra resultados obsoletos.
- Asistente: consume informes y evidencia; la IA interpreta, pero no reemplaza los resultados verificables.
- Reparación: recibe propuestas basadas en hallazgos, presenta diferencias y exige aprobación; después verifica con el analizador y pruebas.
- Selftest: comprueba disponibilidad, versiones, reglas, límites y funcionamiento offline.

No crear un segundo sistema de archivos, historial, memoria, motor de proyectos ni coordinador paralelo.

## 6. Requisitos de seguridad y rendimiento

- No ejecutar código del proyecto en análisis estático.
- No permitir que el análisis escriba o sobrescriba archivos.
- No enviar código a servicios externos automáticamente.
- Dependencias fijadas por versión, auditables y disponibles offline.
- Límites configurables para bytes por archivo, archivos por proyecto, profundidad y tiempo.
- Cancelación efectiva entre archivos y dentro de análisis largos cuando sea posible.
- Procesamiento incremental cuando reduzca trabajo sin comprometer la exactitud.
- Aislar parsers de terceros y validar sus entradas/salidas.
- Ninguna reparación automática ni aprendizaje de reglas sin aprobación.

## 7. Plan mínimo de pruebas y criterios de aceptación

Cada etapa debe incluir pruebas positivas, negativas, casos límite y regresión.

- Sintaxis válida e inválida con ubicación exacta.
- Comentarios y cadenas que contengan texto parecido a código: no deben generar falsos positivos de reglas sintácticas.
- Imports locales válidos, inexistentes, relativos, alias y ciclos cuando aplique.
- Archivos vacíos, binarios, UTF-8 inválido, muy grandes y extensiones desconocidas.
- Proyectos con archivos repetidos, nombres Unicode y rutas anidadas.
- Cancelación antes, durante y después del análisis; ningún resultado obsoleto debe reemplazar el vigente.
- Offline desde una instalación ya preparada; no depender de CDN.
- Integridad: el análisis no altera bytes ni metadatos de los archivos.
- Rendimiento en el Android objetivo: registrar duración, memoria disponible si es medible y comportamiento térmico/batería; no inventar umbrales sin medición inicial.

Una etapa no se considera terminada solo porque las pruebas unitarias pasen: debe superar una prueba real en Android y demostrar que no rompe las funciones existentes.

## 8. Fuera de alcance por ahora

- Compilar o ejecutar arbitrariamente proyectos.
- Reemplazar compiladores, IDE o herramientas especializadas.
- Analizar todos los lenguajes a la vez.
- Reparar o reescribir archivos automáticamente.
- Añadir autonomía, agentes o descargas de modelos grandes.
- Iniciar la conversión a APK antes de completar y validar las mejoras prioritarias.

## 9. Estado inicial y decisión

El `analyzer.js` actual es un inventariador con reglas estáticas iniciales; no ofrece parsing completo ni resolución de dependencias. El Asistente de Código 3 aporta ideas y funciones de flujo útiles, pero no es un analizador profundo listo para copiar. La dirección recomendada es evolucionar el motor actual por adaptadores, aprovechando el legado sin duplicar subsistemas.

**Próximo trabajo técnico:** etapa 1, base fiable del análisis. Antes de tocarla, confirmar el estado exacto de la rama de trabajo y preparar pruebas de regresión sobre el comportamiento actual. No tocar `main`.
