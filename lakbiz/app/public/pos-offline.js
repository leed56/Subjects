import { readSnapshot, listSales, enqueueSale, clearSnapshot } from './pos-offline-db.js';
const $ = id => document.getElementById(id);
const copy = {
  si: {
    lock: 'උපාංගය අගුළු දමන්න', signIn: 'මාර්ගගත පිවිසුම අවශ්‍යයි', unavailable: 'නොබැඳි ප්‍රවේශය අවසන් වී ඇත හෝ ලබා ගත නොහැක. අන්තර්ජාලයට සම්බන්ධ වී පිවිසෙන්න.',
    openSignIn: 'පිවිසුමට යන්න', search: 'භාණ්ඩ සොයන්න හෝ තීරු කේතය කියවන්න', placeholder: 'භාණ්ඩයේ නම, SKU හෝ තීරු කේතය',
    bill: 'වත්මන් බිල්පත', discount: 'වට්ටම (රු.)', save: 'මුදල් බිල්පත සුරකින්න',
    limit: 'නොබැඳිව සුරැකිය හැක්කේ සාමාන්‍ය මුදල් විකුණුම් පමණි. සමමුහුර්ත වන තුරු ලදුපත තාවකාලිකයි.',
    receipt: 'තාවකාලික ලදුපත', print: 'ලදුපත මුද්‍රණය කරන්න', close: 'වසන්න', return: 'මාර්ගගත ගෙවීම් පිටුවට යන්න',
    checking: 'මෙම උපාංගය පරීක්ෂා කරමින්…', offline: 'නොබැඳි මාදිලිය', pending: 'සමමුහුර්ත කිරීමට ඉතිරි බිල්පත්',
    trusted: 'විශ්වාසදායක උපාංගයක පමණක් භාවිත කරන්න.', empty: 'ආරම්භ කිරීමට භාණ්ඩයක් තෝරන්න.', noMatch: 'ගැළපෙන භාණ්ඩ නැත.',
    remove: 'ඉවත් කරන්න', qty: 'ප්‍රමාණය', cash: 'මුදල්', provisional: 'වලාකුළට සමමුහුර්ත කිරීම ඉතිරිව ඇත',
    saved: 'මෙම උපාංගයේ සුරකින ලදී', stock: 'දේශීය තොගය ප්‍රමාණවත් නැත.', multiple: 'මෙම කේතයට භාණ්ඩ කිහිපයක් ඇත. නිවැරදි භාණ්ඩය තෝරන්න.',
    discard: 'සුරැකී නැති බිල්පත අත්හැර උපාංගය අගුළු දමන්නද?', leave: 'සුරැකී නැති බිල්පතෙන් ඉවත් වන්නද?',
    failed: 'දේශීය ගබඩාව පරීක්ෂා කර නැවත උත්සාහ කරන්න.', locked: 'මෙම උපාංගයට වලංගු නොබැඳි ප්‍රවේශයක් නැත.'
  },
  ta: {
    lock: 'சாதனத்தைப் பூட்டு', signIn: 'இணைய உள்நுழைவு தேவை', unavailable: 'இணைப்பில்லா அணுகல் கிடைக்கவில்லை அல்லது காலாவதியானது. இணையத்துடன் இணைந்து உள்நுழையவும்.',
    openSignIn: 'உள்நுழைவு பக்கத்திற்குச் செல்லவும்', search: 'பொருளைத் தேடவும் அல்லது பார்கோடை ஸ்கேன் செய்யவும்', placeholder: 'பொருள் பெயர், SKU அல்லது பார்கோடு',
    bill: 'தற்போதைய பில்', discount: 'தள்ளுபடி (ரூ.)', save: 'பண விற்பனையைச் சேமி',
    limit: 'இணைப்பில்லாமல் நேரடிப் பண விற்பனைகளை மட்டுமே சேமிக்கலாம். ஒத்திசைவு வரை ரசீது தற்காலிகமானது.',
    receipt: 'தற்காலிக ரசீது', print: 'ரசீதை அச்சிடு', close: 'மூடு', return: 'இணைய விற்பனைப் பக்கத்திற்குத் திரும்பு',
    checking: 'இந்தச் சாதனத்தைச் சரிபார்க்கிறது…', offline: 'இணைப்பில்லா நிலை', pending: 'ஒத்திசைவுக்கான பில்கள்',
    trusted: 'நம்பகமான சாதனத்தில் மட்டும் பயன்படுத்தவும்.', empty: 'தொடங்க ஒரு பொருளைத் தேர்ந்தெடுக்கவும்.', noMatch: 'பொருட்கள் எதுவும் பொருந்தவில்லை.',
    remove: 'நீக்கு', qty: 'அளவு', cash: 'பணம்', provisional: 'மேகச் சேவையுடன் ஒத்திசைக்கப்படவில்லை',
    saved: 'இந்தச் சாதனத்தில் சேமிக்கப்பட்டது', stock: 'உள்ளூர் கையிருப்பு போதவில்லை.', multiple: 'இந்தக் குறியீட்டில் பல பொருட்கள் உள்ளன. சரியானதைத் தேர்ந்தெடுக்கவும்.',
    discard: 'சேமிக்காத பில்லை கைவிட்டு சாதனத்தைப் பூட்டவா?', leave: 'சேமிக்காத பில்லிலிருந்து வெளியேறவா?',
    failed: 'உள்ளூர் சேமிப்பைச் சரிபார்த்து மீண்டும் முயலவும்.', locked: 'இந்தச் சாதனத்தில் செல்லுபடியான இணைப்பில்லா அணுகல் இல்லை.'
  },
  en: {
    lock: 'Lock device', signIn: 'Online sign-in required', unavailable: 'Offline access is unavailable or has expired. Reconnect and sign in to LakBiz.',
    openSignIn: 'Open sign in', search: 'Search or scan a barcode', placeholder: 'Product name, SKU or barcode',
    bill: 'Current bill', discount: 'Discount (Rs.)', save: 'Save cash sale',
    limit: 'Only walk-in cash sales are available offline. Receipts remain provisional until synced.',
    receipt: 'Provisional receipt', print: 'Print provisional receipt', close: 'Close', return: 'Return to online checkout',
    checking: 'Checking this device…', offline: 'Offline mode', pending: 'sale(s) awaiting sync',
    trusted: 'Use only on a trusted device.', empty: 'Select a product to start.', noMatch: 'No matching products.',
    remove: 'Remove', qty: 'Quantity', cash: 'Cash', provisional: 'Pending cloud sync',
    saved: 'Saved on this device', stock: 'Insufficient local stock.', multiple: 'Multiple products share this code. Select the correct product.',
    discard: 'Discard the unsaved bill and lock this device?', leave: 'Leave this unsaved bill?',
    failed: 'Check local storage and try again.', locked: 'This device has no valid offline access.'
  }
};
let lang = 'si';
try { const saved = localStorage.getItem('lakbiz-locale'); if (saved && copy[saved]) lang = saved; } catch {}
const t = key => copy[lang][key] || key;
const cart = new Map();
let snapshot, pending = [], saving = false, lastReceipt = null, products = new Map(), reserved = new Map();
const label = product => (lang === 'si' ? product.nameSi : lang === 'ta' ? product.nameTa : '') || product.name;
const money = value => 'Rs. ' + Number(value).toLocaleString('en-LK', { maximumFractionDigits: 2 });
function el(tag, text) { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; }
function signal() { try { localStorage.setItem('lakbiz-local-pos-changed', String(Date.now()) + Math.random()); } catch {} }
function localize() {
  document.documentElement.lang = lang; $('language').value = lang;
  document.querySelectorAll('[data-copy]').forEach(node => { node.textContent = t(node.dataset.copy); });
  $('search').placeholder = t('placeholder');
}
function updateReserved() {
  reserved = new Map();
  for (const sale of pending) for (const line of sale.payload.lines)
    reserved.set(line.productId, (reserved.get(line.productId) || 0) + line.qty);
}
const available = product => Math.max(0, product.stockQty - (reserved.get(product.id) || 0));
function total() {
  let gross = 0;
  for (const [id, qty] of cart) gross += (products.get(id)?.sellPrice || 0) * qty;
  const discount = Math.max(0, Math.min(gross, Number($('discount').value) || 0));
  return { gross, discount, net: Math.round((gross - discount) * 100) / 100 };
}
function add(product) {
  const current = cart.get(product.id) || 0;
  const increment = Math.min(1, available(product) - current);
  if (increment <= 0) { $('status').textContent = t('stock'); return; }
  cart.set(product.id, current + increment); $('search').value = ''; render();
}
function render() {
  if (!snapshot) return;
  const query = $('search').value.trim().toLowerCase();
  const results = $('results'); results.replaceChildren();
  const matches = snapshot.products.filter(p => available(p) > 0 &&
    [p.name, p.nameSi, p.nameTa, p.sku, p.barcode].some(v => v && v.toLowerCase().includes(query))).slice(0, 30);
  for (const product of matches) {
    const button = el('button'); button.type = 'button';
    button.append(el('span', label(product)), el('strong', money(product.sellPrice)));
    button.onclick = () => add(product); results.append(button);
  }
  if (!matches.length) results.append(el('p', t('noMatch')));
  const list = $('cart'); list.replaceChildren();
  for (const [id, qty] of cart) {
    const product = products.get(id); if (!product) continue;
    const row = el('div'); row.className = 'line';
    row.append(el('span', label(product) + ' · ' + money(product.sellPrice)));
    const input = el('input'); input.type = 'number'; input.min = '0'; input.step = 'any'; input.max = String(available(product));
    input.value = String(qty); input.setAttribute('aria-label', t('qty') + ': ' + label(product));
    input.onchange = () => {
      const next = Math.max(0, Math.min(available(product), Number(input.value) || 0));
      if (next) cart.set(id, next); else cart.delete(id); render();
    };
    const remove = el('button', t('remove')); remove.onclick = () => { cart.delete(id); render(); };
    row.append(input, remove); list.append(row);
  }
  if (!cart.size) list.append(el('p', t('empty')));
  const { net } = total(); $('total').textContent = money(net);
  $('save').disabled = saving || !cart.size || net <= 0 || Date.now() >= snapshot.expiresAt;
}
function status() { $('status').textContent = t('offline') + ' · ' + pending.length + ' ' + t('pending') + '. ' + t('trusted'); }
async function load() {
  try {
    snapshot = await readSnapshot();
    if (!snapshot || snapshot.expiresAt <= Date.now()) throw new Error('Expired');
    products = new Map(snapshot.products.map(product => [product.id, product]));
    pending = await listSales(snapshot.orgId, snapshot.userId); updateReserved();
    $('shop').textContent = snapshot.shopName;
    $('workspace').hidden = false; $('unavailable').hidden = true;
    status(); render(); $('search').focus();
  } catch {
    snapshot = undefined; $('shop').textContent = 'LakBiz';
    $('workspace').hidden = true; $('unavailable').hidden = false; $('status').textContent = t('locked');
  }
}
$('language').onchange = () => {
  lang = $('language').value;
  try { localStorage.setItem('lakbiz-locale', lang); } catch {}
  localize(); if (snapshot) { status(); render(); } else $('status').textContent = t('locked');
};
$('search').oninput = render;
$('search').onkeydown = event => {
  if (event.key !== 'Enter' || !snapshot) return;
  event.preventDefault();
  const value = $('search').value.trim().toLowerCase();
  if (!value) return;
  const exact = snapshot.products.filter(p => [p.sku, p.barcode].some(v => v && v.toLowerCase() === value));
  if (exact.length === 1) { add(exact[0]); return; }
  if (exact.length > 1) { $('status').textContent = t('multiple'); return; }
  if (value.length >= 3) {
    const suffix = snapshot.products.filter(p => [p.sku, p.barcode].some(v => v && v.toLowerCase().endsWith(value)));
    if (suffix.length === 1) { add(suffix[0]); return; }
    if (suffix.length > 1) { $('status').textContent = t('multiple'); return; }
  }
};
window.addEventListener('keydown', event => {
  if (!snapshot) return;
  if (event.key === 'F2') { event.preventDefault(); $('search').focus(); $('search').select(); }
  else if (event.key === 'F9' && !$('save').disabled) { event.preventDefault(); $('save').click(); }
});
$('discount').oninput = render;
$('save').onclick = async () => {
  if (saving || !cart.size || !snapshot) return;
  saving = true; render();
  try {
    const id = 'sale-' + crypto.randomUUID(), createdAt = new Date().toISOString(), amounts = total();
    const lines = [...cart].map(([productId, qty]) => ({ productId, qty, unitPrice: products.get(productId).sellPrice }));
    const payload = { saleId: id, discount: amounts.discount, lines, tenders: [{ id: id + '-tender-1', kind: 'cash', amount: amounts.net }] };
    await enqueueSale({ id, orgId: snapshot.orgId, userId: snapshot.userId, createdAt, payload });
    lastReceipt = { id, createdAt };
    const body = $('receipt-body'); body.replaceChildren(el('p', 'LOCAL-' + id), el('p', createdAt));
    for (const line of lines) body.append(el('p', label(products.get(line.productId)) + ' × ' + line.qty + ' · ' + money(line.qty * line.unitPrice)));
    body.append(el('strong', t('cash') + ' · ' + money(amounts.net)), el('p', t('provisional')));
    $('receipt').hidden = false; cart.clear(); $('discount').value = '0';
    pending = await listSales(snapshot.orgId, snapshot.userId); updateReserved();
    $('status').textContent = t('saved') + ' · ' + pending.length + ' ' + t('pending'); signal();
  } catch (error) {
    $('status').textContent = (error.message || '') + ' ' + t('failed');
  } finally { saving = false; render(); }
};
$('print').onclick = () => { if (lastReceipt) window.print(); };
$('dismiss').onclick = () => { $('receipt').hidden = true; $('search').focus(); void reconnect(); };
$('lock').onclick = async () => {
  if (cart.size && !confirm(t('discard'))) return;
  try { await clearSnapshot(); snapshot = undefined; cart.clear(); $('receipt').hidden = true; await load(); signal(); }
  catch { $('status').textContent = t('failed'); }
};
async function reconnect() {
  if (!navigator.onLine || cart.size || saving || !snapshot || !$('receipt').hidden) return;
  try {
    const response = await fetch('/lakbiz/sales', { cache: 'no-store', redirect: 'manual' });
    if (response.ok && !response.redirected && response.type !== 'opaqueredirect' &&
        response.headers.get('content-type')?.includes('text/html')) location.replace('/lakbiz/sales');
  } catch {}
}
window.addEventListener('online', reconnect);
window.setInterval(() => { if (snapshot && Date.now() >= snapshot.expiresAt) void load(); else void reconnect(); }, 30000);
$('return').onclick = event => { if (cart.size && !confirm(t('leave'))) event.preventDefault(); };
localize(); $('status').textContent = t('checking'); await load();