// Registro interno y explícito de complementos de análisis.
// No descarga, evalúa ni ejecuta complementos externos.
const definitions = Object.freeze([
  Object.freeze({
    id: "javascript-acorn",
    name: "Analizador sintáctico JavaScript",
    version: "8.15.0",
    language: "JavaScript",
    extensions: Object.freeze(["js", "mjs", "cjs"]),
    load: () => import("./plugins/javascript-acorn.js")
  })
]);
const loaded = new Map();

export function listAnalyzerPlugins() {
  return definitions.map(({id,name,version,language,extensions}) => ({
    id,name,version,language,extensions:[...extensions],enabled:true
  }));
}

export async function loadAnalyzerPlugin(id) {
  const definition = definitions.find(plugin => plugin.id === id);
  if (!definition) throw new Error("Complemento de análisis desconocido: " + id);
  if (!loaded.has(id)) {
    const pending = definition.load().then(module => {
      const plugin = module.default;
      if (!plugin || typeof plugin.analyze !== "function") {
        throw new Error("El complemento no ofrece una función analyze válida");
      }
      return plugin;
    }).catch(error => {
      loaded.delete(id);
      throw error;
    });
    loaded.set(id,pending);
  }
  return loaded.get(id);
}
