export const redactSecrets=value=>{
 let s=String(value),changed=false;
 const rules=[
  [/-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----[\\s\\S]*?-----END (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/g,'[CLAVE PRIVADA REDACTADA]'],
  [/\\bBearer\\s+[A-Za-z0-9._~+\\/-]{12,}=?/gi,'Bearer [TOKEN REDACTADO]'],
  [/\\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})\\b/g,'[TOKEN GITHUB REDACTADO]'],
  [/\\bsk-(?:live-)?[A-Za-z0-9_-]{20,}\\b/g,'[CLAVE API REDACTADA]'],
  [/\\bAIza[0-9A-Za-z_-]{30,}\\b/g,'[CLAVE API REDACTADA]'],
  [/\\b(AWS[_-]?(?:SECRET[_-]?ACCESS[_-]?KEY|ACCESS[_-]?KEY[_-]?ID|SESSION[_-]?TOKEN)|aws(?:SecretAccessKey|AccessKeyId|SessionToken))(\\s*[:=]\\s*)(["']?)[A-Za-z0-9_./+=:-]{8,}\\3/gi,'$1$2$3[DATO REDACTADO]$3'],
  [/\\b(api[_-]?key|access[_-]?key(?:[_-]?id)?|secret(?:[_-]?access[_-]?key)?|client[_-]?secret|private[_-]?key|token|password|passwd)\\s*[:=]\\s*(["']?)[A-Za-z0-9_./+=:-]{8,}\\2/gi,'$1=[DATO REDACTADO]']
 ];
 for(const [re,mask] of rules){const next=s.replace(re,mask);if(next!==s){s=next;changed=true}}
 return{value:s,changed};
};
