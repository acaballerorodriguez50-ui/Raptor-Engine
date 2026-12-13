// DOM mínimo para probar la lógica de chat-ui.js sin dependencias. No mide diseño ni CSS.
export class El {
  constructor(doc, tag) { this.doc = doc; this.tagName = tag.toUpperCase(); this.id = ''; this.children = []; this.parent = null; this.className = ''; this._text = ''; this.hidden = false; this.disabled = false; this.value = ''; this.attrs = {}; this.dataset = {}; this.style = {}; this.type = ''; this.onclick = null; this.onkeydown = null; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children.forEach(c => { c.parent = null; }); this.children = []; }
  append(...nodes) { for (const n of nodes) { if (n.parent) n.parent.children = n.parent.children.filter(c => c !== n); n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children.forEach(c => { c.parent = null; }); this.children = []; this.append(...nodes); }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; } }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  scrollIntoView() {}
  focus() { this.doc.activeElement = this; }
  querySelectorAll(sel) {
    const out = [], walk = n => { for (const c of n.children) { if ((sel === 'button' && c.tagName === 'BUTTON') || (sel === '[data-chat-nav]' && c.dataset.chatNav)) out.push(c); walk(c); } };
    walk(this); return out;
  }
}
export function makeDoc(ids) {
  const doc = { activeElement: null, listeners: {}, byId: {} };
  doc.createElement = tag => new El(doc, tag);
  doc.getElementById = id => {
    const seen = new Set();
    const find = node => {
      if (!node || seen.has(node)) return null;
      seen.add(node);
      if (node.id === id) return node;
      for (const child of node.children || []) { const match = find(child); if (match) return match; }
      return null;
    };
    for (const root of Object.values(doc.byId)) { const match = find(root); if (match) return match; }
    return doc.byId[id] ?? null;
  };
  doc.addEventListener = (type, fn) => { (doc.listeners[type] ||= []).push(fn); };
  doc.fire = (type, event) => (doc.listeners[type] || []).forEach(fn => fn(event));
  const dynamicWorkspaceIds = new Set(['chatWorkspace','chatWorkspaceTitle','chatWorkspaceBody','chatWorkspaceActions','chatWorkspaceToggle','chatWorkspaceClose']);
  for (const id of ids) if (!dynamicWorkspaceIds.has(id)) { doc.byId[id] = new El(doc, 'div'); doc.byId[id].id = id; }
  for (const id of ['chatDrawer', 'chatBackdrop']) doc.byId[id].hidden = true;
  const nav = doc.byId.chatDrawer;
  for (const target of ['projects', 'settings', 'logs', 'tools']) { const b = new El(doc, 'button'); b.dataset.chatNav = target; nav.append(b); }
  return doc;
}
export const CHAT_IDS = ['chatLog', 'chatInput', 'chatSend', 'chatWorkspace', 'chatWorkspaceTitle', 'chatWorkspaceBody', 'chatWorkspaceActions', 'chatWorkspaceToggle', 'chatWorkspaceClose', 'chatDrawer', 'chatBackdrop', 'chatDrawerOpen', 'chatDrawerClose', 'chatDrawerProject', 'chatDrawerCaps', 'chatNew', 'chatProject'];
