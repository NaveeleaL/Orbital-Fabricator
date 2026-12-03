// Tiny DOM helper. All text is inserted as text nodes, never as HTML,
// so data from the database can't inject markup.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  let checked;
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'value') value = v;
    else if (k === 'checked') checked = v;
    else if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    el.append(c instanceof Node ? c : String(c));
  }
  // set after children so <select> already has its options
  if (value !== undefined) el.value = value;
  if (checked !== undefined) el.checked = !!checked;
  return el;
}

export function toast(message, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) box = document.body.appendChild(h('div', { id: 'toasts' }));
  const t = h('div', { class: `toast ${kind}` }, message);
  box.append(t);
  setTimeout(() => t.remove(), 2500);
}
