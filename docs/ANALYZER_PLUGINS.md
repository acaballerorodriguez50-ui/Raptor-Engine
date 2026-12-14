# Complementos de análisis de Raptor Engine

Estado: integración técnica y CI superadas en rama de trabajo; pendiente de prueba real en Android.

## Propósito

Permitir que Raptor Engine incorpore analizadores especializados sin convertirlos en dependencias inseparables del núcleo ni cargarlos todos al iniciar la aplicación.

## Reglas de la arquitectura

- El registro de complementos es explícito y mantenido por Raptor Engine.
- Cada complemento tiene identificador, nombre, versión, lenguaje y extensiones admitidas.
- Los módulos se cargan de forma diferida cuando se analiza un archivo compatible.
- Los complementos integrados se distribuyen junto a la aplicación y se almacenan en la caché offline.
- No se descargan ni ejecutan complementos remotos, código arbitrario o scripts aportados por proyectos.
- Un complemento analiza contenido recibido y devuelve hallazgos; no escribe archivos, no ejecuta el proyecto y no se conecta a servicios externos.
- El núcleo normaliza sus hallazgos para mantener una interfaz común con el asistente y el flujo de reparación.
- Un fallo al cargar un complemento se informa como aviso y no debe borrar ni modificar el proyecto.
- Las reparaciones continúan siendo propuestas sujetas a aprobación del usuario.

## Contrato mínimo

El registro describe el complemento y proporciona un cargador. El módulo cargado expone una función analyze(source, {path, signal}) que devuelve una lista de hallazgos y metadatos del parser. La cancelación se respeta mediante AbortSignal. El núcleo conserva la responsabilidad de límites de tamaño, decodificación, normalización y coordinación por proyecto/versión.

## Primer complemento: JavaScript con Acorn

- Identificador: javascript-acorn.
- Versión fijada: Acorn 8.15.0.
- Licencia: MIT; se conservan los archivos de licencia y aviso de procedencia.
- Archivos analizados: .js, .mjs y .cjs.
- .js y .mjs se interpretan como módulos; .cjs como script CommonJS.
- El parser valida sintaxis ECMAScript y devuelve errores con línea y columna.
- No ejecuta el AST, no resuelve imports y no comprueba dependencias.
- JSX, TS y TSX no están cubiertos por este complemento.
- La carga del parser es diferida y no requiere red; el archivo se incluye en Pages y en el Service Worker.

## Evolución

Añadir un complemento solo cuando resuelva una necesidad real, tenga una fuente/licencia verificable, tamaño razonable, versión fijada, carga local/offline y pruebas positivas, negativas, de límites y de cancelación. No crear un sistema de instalación de complementos de terceros ni una tienda de extensiones en esta etapa.
