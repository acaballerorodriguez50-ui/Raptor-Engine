const SECRET_RULES = Object.freeze([
  {
    id: 'private-key-block',
    severity: 'critical',
    message: 'Se encontró un bloque de clave privada.',
    pattern: /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/g
  },
  {
    id: 'github-token',
    severity: 'high',
    message: 'Se encontró un token con formato de GitHub.',
    pattern: /\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g
  },
  {
    id: 'bearer-token',
    severity: 'high',
    message: 'Se encontró un posible token Bearer.',
    pattern: /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}=?/gi
  },
  {
    id: 'provider-api-key',
    severity: 'high',
    message: 'Se encontró una clave con formato de proveedor de API.',
    pattern: /\b(?:sk-(?:live-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,})\b/g
  },
  {
    id: 'slack-token',
    severity: 'high',
    message: 'Se encontró un token con formato de Slack.',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g
  },
  {
    id: 'aws-access-key-id',
    severity: 'high',
    message: 'Se encontró un identificador de clave de acceso AWS; comprueba si está acompañado de una clave secreta.',
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g
  },
  {
    id: 'secret-assignment',
    severity: 'medium',
    message: 'Una asignación parece contener una credencial o secreto.',
    pattern: /\b(api[_-]?key|client[_-]?secret|secret|token|password|passwd|access[_-]?key)\b['"]?\s*[:=]\s*(['"]?)(?!\$\{)([A-Za-z0-9_./+=-]{8,})\2/gi
  }
]);

const PLACEHOLDERS = /^(?:your[_-]?.*|change[_-]?me|example|placeholder|redacted|redactado|none|null|undefined|xxxxxxxx+|\*{4,})$/i;
const MAX_FINDINGS_PER_FILE = 25;

export const redactSecrets = value => {
  let text = String(value);
  let changed = false;
  const rules = [
    [/-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/g, '[CLAVE PRIVADA REDACTADA]'],
    [/\bBearer\s+[A-Za-z0-9._~+\/-]{12,}=?/gi, 'Bearer [TOKEN REDACTADO]'],
    [/\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, '[TOKEN GITHUB REDACTADO]'],
    [/\b(?:sk-(?:live-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,})\b/g, '[CLAVE API REDACTADA]'],
    [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[TOKEN SLACK REDACTADO]'],
    [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[IDENTIFICADOR AWS REDACTADO]'],
    [/\b(api[_-]?key|client[_-]?secret|secret|token|password|passwd|access[_-]?key)\b['"]?\s*[:=]\s*(['"]?)(?!\$\{)([A-Za-z0-9_./+=-]{8,})\2/gi, '$1=[DATO REDACTADO]']
  ];
  for (const [pattern, replacement] of rules) {
    const next = text.replace(pattern, replacement);
    if (next !== text) {
      text = next;
      changed = true;
    }
  }
  return { value: text, changed };
};

function sensitiveFileRule(path) {
  const name = String(path).replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (/^\.env(?:\.(?!example$|sample$|template$|dist$).+)?$/.test(name)) {
    return { id: 'environment-file', severity: 'high', message: 'El nombre del archivo corresponde a una configuración de entorno que podría contener secretos.' };
  }
  if (/^(?:id_rsa|id_ed25519|credentials\.json|service-account(?:-[^.]*)?\.json)$/.test(name) || /\.(?:pem|key|p12|pfx|keystore)$/.test(name)) {
    return { id: 'credential-file', severity: 'critical', message: 'El nombre del archivo corresponde a una posible clave o almacén de credenciales.' };
  }
  return null;
}

function byteLength(value) {
  return typeof value === 'string' ? new TextEncoder().encode(value).byteLength : value.byteLength;
}

function decodeText(value) {
  if (typeof value === 'string') return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(value);
  } catch {
    return null;
  }
}

/**
 * Inspecciona nombres y contenido de archivos propuestos sin modificarlos.
 * No valida rutas ni autoriza escrituras: esas responsabilidades pertenecen a VCS y Repair Workflow.
 */
export function inspectSecurityChanges(files, options = {}) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw Error('Los cambios que se van a inspeccionar deben ser un objeto de archivos.');
  }
  const limits = {
    maxFiles: options.maxFiles ?? 500,
    maxFileBytes: options.maxFileBytes ?? 256_000,
    maxTotalBytes: options.maxTotalBytes ?? 2_000_000
  };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1) throw Error('Límite de inspección no válido: ' + name);
  }

  const entries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
  const findings = [];
  const skipped = [];
  let scannedFiles = 0;
  let totalBytes = 0;
  let truncatedFindings = false;

  for (let index = 0; index < entries.length; index++) {
    const [path, value] = entries[index];
    if (typeof path !== 'string' || !path.trim()) throw Error('La inspección recibió una ruta de archivo no válida.');
    if (typeof value !== 'string' && !(value instanceof Uint8Array)) {
      throw Error('El contenido de un archivo no es texto ni bytes válidos: ' + path);
    }
    if (index >= limits.maxFiles) {
      skipped.push({ path, reason: 'file-count-limit' });
      continue;
    }

    const size = byteLength(value);
    if (size > limits.maxFileBytes) {
      skipped.push({ path, reason: 'file-size-limit' });
      continue;
    }
    if (totalBytes + size > limits.maxTotalBytes) {
      skipped.push({ path, reason: 'total-size-limit' });
      for (const [remainingPath] of entries.slice(index + 1)) skipped.push({ path: remainingPath, reason: 'total-size-limit' });
      break;
    }
    totalBytes += size;

    const fileRule = sensitiveFileRule(path);
    if (fileRule) findings.push({ ...fileRule, path, line: null });

    const text = decodeText(value);
    if (text === null) {
      skipped.push({ path, reason: 'binary-or-invalid-utf8' });
      continue;
    }
    scannedFiles++;

    for (const rule of SECRET_RULES) {
      rule.pattern.lastIndex = 0;
      let match;
      while ((match = rule.pattern.exec(text)) !== null) {
        if (rule.id === 'secret-assignment' && PLACEHOLDERS.test(match[3])) continue;
        if (findings.filter(item => item.path === path).length >= MAX_FINDINGS_PER_FILE) {
          truncatedFindings = true;
          break;
        }
        const line = text.slice(0, match.index).split('\n').length;
        findings.push({ id: rule.id, severity: rule.severity, message: rule.message, path, line });
        if (match[0].length === 0) rule.pattern.lastIndex++;
      }
      if (truncatedFindings && findings.filter(item => item.path === path).length >= MAX_FINDINGS_PER_FILE) break;
    }
  }

  const complete = skipped.length === 0 && !truncatedFindings;
  return {
    status: findings.length ? 'review-required' : complete ? 'no-matches' : 'incomplete',
    complete,
    scannedFiles,
    totalBytes,
    findings,
    skipped,
    truncatedFindings,
    scope: 'Inspección estática limitada a nombres de archivo y patrones conocidos de credenciales; no demuestra que un proyecto sea seguro.'
  };
}
