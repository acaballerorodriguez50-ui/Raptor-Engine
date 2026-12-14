import * as acorn from "../vendor/acorn-8.15.0.mjs";

const VERSION = "8.15.0";
const plugin = {
  id: "javascript-acorn",
  version: VERSION,
  analyze(source, {path="",signal}={}) {
    if (signal?.aborted) throw new Error("Análisis cancelado");
    const sourceType = /\.cjs$/i.test(path) ? "script" : "module";
    try {
      acorn.parse(source, {
        ecmaVersion: "latest",
        sourceType,
        locations: true,
        allowHashBang: true,
        allowReturnOutsideFunction: sourceType === "script",
        sourceFile: path || undefined
      });
      if (signal?.aborted) throw new Error("Análisis cancelado");
      return {issues:[],parser:"Acorn",parserVersion:VERSION};
    } catch (error) {
      if (signal?.aborted) throw new Error("Análisis cancelado");
      if (!error || !error.loc) throw error;
      return {
        parser:"Acorn",parserVersion:VERSION,
        issues:[{
          level:"error",
          code:"JavaScript inválido",
          detail:"Error sintáctico detectado por Acorn: "+String(error.message||"sintaxis no válida"),
          line:error.loc.line,
          column:error.loc.column
        }]
      };
    }
  }
};

export default plugin;
