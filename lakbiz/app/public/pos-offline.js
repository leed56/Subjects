import { readSnapshot, listSales, enqueueSale, clearSnapshot } from './pos-offline-db.js';

const $ = id => document.getElementById(id);

const copy = {
  si: {
    offlineBadge: 'LAKBIZ · OFFLINE POS',
    lock: 'උපාංගය අගුළු දමන්න',
    signIn: 'මාර්ගගත පිවිසුම අවශ්‍යයි',
    unavailable: 'නොබැඳි ප්‍රවේශය අවසන් වී ඇත හෝ ලබා ගත නොහැක. අන්තර්ජාලයට සම්බන්ධ වී පිවිසෙන්න.',
    openSignIn: 'පිවිසුමට යන්න',
    placeholder: 'භාණ්ඩයේ නම, තීරු කේතය හෝ අවසන් අංක 3...',
    scannerReady: 'USB ස්කෑනරය සූදානම්',
    newBill: '+ නව බිල්පත',
    shortcuts: 'F2 සොයන්න · Enter ස්කෑන් · F9 සම්පූර්ණ කරන්න',
    allProducts: 'සියලු භාණ්ඩ',
    promptTitle: 'භාණ්ඩයක් සොයන්න හෝ බාර්කෝඩ් ස්කෑන් කරන්න',
    promptHint: 'නම, බාර්කෝඩ් හෝ අවසන් අංක 3 ටයිප් කරන්න — නැතිනම් ඉහළින් අංශයක් තෝරන්න.',
    recentBills: 'මෑත නොබැඳි බිල්පත්',
    reprint: 'බිල',
    checkoutEyebrow: 'ගෙවීම',
    bill: 'බිල්පත',
    totalLabel: 'මුළු එකතුව',
    itemsTotal: 'භාණ්ඩ එකතුව',
    discountShort: 'වට්ටම',
    cashReceived: 'ලැබුණු මුදල',
    cashShortfall: 'ලැබුණු මුදල බිල්පත් වටිනාකමට වඩා අඩුයි.',
    savedReceiptWarning: 'බිල්පත සුරකින ලදී. අවසන් බිලෙන් නැවත බලන්න. මුදල් නැවත ලබා නොගන්න.',
    changeLabel: 'ඉතිරි මුදල',
    save: 'ගෙවීම සම්පූර්ණ කරන්න (F9)',
    previewBill: 'බිල බලන්න',
    lastBill: 'අවසන් බිල',
    limit: 'නොබැඳිව මුදල් (Cash) විකුණුම් පමණි · අන්තර්ජාලය ලැබුණු විගස සමමුහුර්ත වේ.',
    print: 'මුද්‍රණය කරන්න (Enter)',
    close: 'වසන්න (Esc)',
    return: 'Online POS',
    checking: 'උපාංගය පරීක්ෂා කරමින්…',
    offline: 'නොබැඳි මාදිලිය',
    pending: 'සමමුහුර්ත වීමට ඉතිරි',
    empty: 'භාණ්ඩයක් තෝරන්න හෝ බාර්කෝඩ් ස්කෑන් කරන්න.',
    noMatch: 'ගැළපෙන භාණ්ඩ නැත.',
    cash: 'මුදල් (Cash)',
    saved: 'බිල්පත සුරකින ලදී',
    stock: 'දේශීය තොගය ප්‍රමාණවත් නැත.',
    multiple: 'මෙම කේතයට භාණ්ඩ කිහිපයක් ඇත. නිවැරදි භාණ්ඩය තෝරන්න.',
    discard: 'සුරැකී නැති බිල්පත අත්හැර උපාංගය අගුළු දමන්නද?',
    leave: 'සුරැකී නැති බිල්පතෙන් ඉවත් වන්නද?',
    failed: 'දේශීය ගබඩාව පරීක්ෂා කර නැවත උත්සාහ කරන්න.',
    locked: 'මෙම උපාංගයට වලංගු නොබැඳි ප්‍රවේශයක් නැත.',
    rcpBillNo: 'බිල්පත් අංකය :',
    rcpQty: 'ප්‍රමාණය',
    rcpMrp: 'වෙළඳ මිල',
    rcpPrice: 'අපේ මිල',
    rcpVal: 'වටිනාකම',
    rcpBillVal: 'බිල්පත් වටිනාකම',
    rcpTotal: 'මුළු එකතුව',
    rcpPaid: 'මුදල්',
    rcpChange: 'ඉතිරි මුදල',
    rcpSavings: 'ඔබ ලැබූ ලාභය',
    rcpItems: 'භාණ්ඩ සංඛ්‍යාව',
    rcpProvisional: 'තාවකාලික නොබැඳි බිල්පත · වලාකුළට ස්වයංක්‍රීයව සමමුහුර්ත වේ',
    rcpThanks: 'පැමිණීමට ස්තූතියි!',
  },
  ta: {
    offlineBadge: 'LAKBIZ · OFFLINE POS',
    lock: 'சாதனத்தைப் பூட்டு',
    signIn: 'இணைய உள்நுழைவு தேவை',
    unavailable: 'இணைப்பில்லா அணுகல் கிடைக்கவில்லை அல்லது காலாவதியானது. இணையத்துடன் இணைந்து உள்நுழையவும்.',
    openSignIn: 'உள்நுழைவு பக்கத்திற்குச் செல்லவும்',
    placeholder: 'பொருள் பெயர், பார்கோடு அல்லது கடைசி 3 இலக்கங்கள்...',
    scannerReady: 'USB ஸ்கேனர் தயார்',
    newBill: '+ புதிய பில்',
    shortcuts: 'F2 தேடு · Enter ஸ்கேன் · F9 முடி',
    allProducts: 'அனைத்து பொருட்கள்',
    promptTitle: 'பொருளைத் தேடவும் அல்லது பார்கோடை ஸ்கேன் செய்யவும்',
    promptHint: 'பெயர், பார்கோடு அல்லது கடைசி 3 இலக்கங்களைத் தட்டச்சு செய்யவும்.',
    recentBills: 'சமீபத்திய இணைப்பில்லா பில்கள்',
    reprint: 'பில்',
    checkoutEyebrow: 'கட்டணம்',
    bill: 'பில்',
    totalLabel: 'மொத்தம்',
    itemsTotal: 'பொருட்கள் மொத்தம்',
    discountShort: 'தள்ளுபடி',
    cashReceived: 'பெற்ற பணம்',
    cashShortfall: 'பெற்ற பணம் பில் தொகையை விடக் குறைவு.',
    savedReceiptWarning: 'பில் சேமிக்கப்பட்டது. கடைசி பில்லை மீண்டும் பார்க்கவும். பணத்தை மறுபடியும் பெற வேண்டாம்.',
    changeLabel: 'மீதி',
    save: 'கட்டணத்தை முடிக்கவும் (F9)',
    previewBill: 'பில் பார்',
    lastBill: 'கடைசி பில்',
    limit: 'இணைப்பில்லாமல் பண விற்பனை மட்டும் · இணையம் வந்ததும் தானாக ஒத்திசையும்.',
    print: 'அச்சிடு (Enter)',
    close: 'மூடு (Esc)',
    return: 'Online POS',
    checking: 'சாதனத்தைச் சரிபார்க்கிறது…',
    offline: 'இணைப்பில்லா நிலை',
    pending: 'ஒத்திசைவுக்காகக் காத்திருக்கிறது',
    empty: 'தொடங்க ஒரு பொருளைத் தேர்ந்தெடுக்கவும்.',
    noMatch: 'பொருட்கள் எதுவும் பொருந்தவில்லை.',
    cash: 'பணம் (Cash)',
    saved: 'பில் சேமிக்கப்பட்டது',
    stock: 'உள்ளூர் கையிருப்பு போதவில்லை.',
    multiple: 'இந்தக் குறியீட்டில் பல பொருட்கள் உள்ளன. சரியானதைத் தேர்ந்தெடுக்கவும்.',
    discard: 'சேமிக்காத பில்லை கைவிட்டு சாதனத்தைப் பூட்டவா?',
    leave: 'சேமிக்காத பில்லிலிருந்து வெளியேறவா?',
    failed: 'உள்ளூர் சேமிப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
    locked: 'இந்தச் சாதனத்தில் செல்லுபடியான இணைப்பில்லா அணுகல் இல்லை.',
    rcpBillNo: 'பில் எண் :',
    rcpQty: 'அளவு',
    rcpMrp: 'சில்லறை',
    rcpPrice: 'நமது விலை',
    rcpVal: 'மதிப்பு',
    rcpBillVal: 'பில் தொகை',
    rcpTotal: 'மொத்த தொகை',
    rcpPaid: 'பணம்',
    rcpChange: 'மீதி',
    rcpSavings: 'உங்கள் சேமிப்பு',
    rcpItems: 'பொருட்கள் எண்ணிக்கை',
    rcpProvisional: 'தற்காலிக இணைப்பில்லா ரசீது · இணையத்தில் தானாக ஒத்திசையும்',
    rcpThanks: 'நன்றி! மீண்டும் வருக!',
  },
  en: {
    offlineBadge: 'LAKBIZ · OFFLINE POS',
    lock: 'Lock device',
    signIn: 'Online sign-in required',
    unavailable: 'Offline access is unavailable or has expired. Reconnect and sign in to LakBiz.',
    openSignIn: 'Open sign in',
    placeholder: 'Search products, scan barcode or enter last 3 digits...',
    scannerReady: 'USB Scanner Ready',
    newBill: '+ New bill',
    shortcuts: 'F2 Search · Enter Scan · F9 Complete',
    allProducts: 'All Products',
    promptTitle: 'Search a product or scan a barcode',
    promptHint: 'Type a name, barcode, or last 3 digits — or pick a category above.',
    recentBills: 'Recent offline bills',
    reprint: 'Bill',
    checkoutEyebrow: 'CHECKOUT',
    bill: 'Cart',
    totalLabel: 'TOTAL',
    itemsTotal: 'Items total',
    discountShort: 'Discount',
    cashReceived: 'Cash received',
    cashShortfall: 'Cash received is below the bill total.',
    savedReceiptWarning: 'Sale saved. Reopen the last bill if needed. Do not collect cash again.',
    changeLabel: 'Balance',
    save: 'Complete payment (F9)',
    previewBill: 'Invoice',
    lastBill: 'Last bill',
    limit: 'Walk-in Cash only offline · Auto-syncs to cloud when internet returns.',
    print: 'Print receipt (Enter)',
    close: 'Close (Esc)',
    return: 'Online POS',
    checking: 'Checking this device…',
    offline: 'Offline mode',
    pending: 'awaiting sync',
    empty: 'Scan a barcode or choose products from the left to build the bill.',
    noMatch: 'No matching products.',
    cash: 'Cash',
    saved: 'Sale saved offline',
    stock: 'Insufficient local stock.',
    multiple: 'Multiple products share this code. Select the correct product.',
    discard: 'Discard the unsaved bill and lock this device?',
    leave: 'Leave this unsaved bill?',
    failed: 'Check local storage and try again.',
    locked: 'This device has no valid offline access.',
    rcpBillNo: 'Bill No :',
    rcpQty: 'Qty',
    rcpMrp: 'Retail',
    rcpPrice: 'Our Price',
    rcpVal: 'Value',
    rcpBillVal: 'Bill Total',
    rcpTotal: 'Net Total',
    rcpPaid: 'Cash',
    rcpChange: 'Change',
    rcpSavings: 'Your Savings',
    rcpItems: 'Item Count',
    rcpProvisional: 'Provisional offline receipt · Auto-syncs when online',
    rcpThanks: 'Thank you! Come again.',
  },
};

let lang = 'si';
try {
  const saved = localStorage.getItem('lakbiz-locale');
  if (saved && copy[saved]) lang = saved;
} catch {}

const t = key => copy[lang][key] || key;
const cart = new Map(); // insertion order; rendered newest-first
let snapshot;
let pending = [];
let saving = false;
let lastReceipt = null;
let products = new Map();
let reserved = new Map();
let activeCategory = '__all__';

const label = product => (lang === 'si' ? product.nameSi : lang === 'ta' ? product.nameTa : '') || product.name;
const money = value => 'Rs. ' + Number(value || 0).toLocaleString('en-LK', { maximumFractionDigits: 2 });
const num2 = value => Number(value || 0).toFixed(2);
const cents = value => Math.round((value + Number.EPSILON) * 100);
const qtyFmt = value => (Number.isInteger(value) ? String(value) : Number(value).toFixed(3));

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function signal() {
  try { localStorage.setItem('lakbiz-local-pos-changed', String(Date.now()) + Math.random()); } catch {}
}

function localize() {
  document.documentElement.lang = lang;
  $('language').value = lang;
  document.querySelectorAll('[data-copy]').forEach(node => {
    node.textContent = t(node.dataset.copy);
  });
  $('search').placeholder = t('placeholder');
}

function updateReserved() {
  reserved = new Map();
  for (const sale of pending) {
    for (const line of sale.payload.lines) {
      reserved.set(line.productId, (reserved.get(line.productId) || 0) + line.qty);
    }
  }
}

const available = product => Math.max(0, product.stockQty - (reserved.get(product.id) || 0));

function total() {
  let grossCents = 0;
  let mrpSavings = 0;
  for (const [id, qty] of cart) {
    const prod = products.get(id);
    if (!prod) continue;
    grossCents += cents(prod.sellPrice * qty);
    if (prod.mrp && prod.mrp > prod.sellPrice) {
      mrpSavings += (prod.mrp - prod.sellPrice) * qty;
    }
  }
  const gross = grossCents / 100;
  const discount = Math.max(0, Math.min(grossCents, cents(Number($('discount').value) || 0))) / 100;
  const net = (grossCents - cents(discount)) / 100;
  const cashRaw = $('cash-received').value.trim();
  const cashNumber = Number(cashRaw);
  // Blank means exact cash, consistent with the main POS; explicit short
  // tender must never be recorded as fully paid.
  const cashValid = !$('cash-received').validity.badInput &&
    (cashRaw === '' || (Number.isFinite(cashNumber) && cashNumber >= 0 && cents(cashNumber) >= cents(net)));
  const cashIn = cashRaw === '' ? net : Math.max(0, cents(cashNumber) / 100);
  const change = cashValid && net > 0 ? Math.max(0, cents(cashIn) - cents(net)) / 100 : 0;
  return { gross, discount, net, cashIn, cashValid, change, savings: Math.round((mrpSavings + discount) * 100) / 100 };
}

function add(product) {
  if (saving) return;
  const current = cart.get(product.id) || 0;
  const increment = Math.min(1, available(product) - current);
  if (increment <= 0) {
    $('status').textContent = t('stock');
    return;
  }
  // Delete & re-insert so latest scanned/added product always floats to the top
  cart.delete(product.id);
  cart.set(product.id, current + increment);
  $('search').value = '';
  render();
  $('search').focus();
}

function renderCategories() {
  const bar = $('categories');
  bar.replaceChildren();
  if (!snapshot) return;
  const counts = new Map();
  let totalAvailable = 0;
  for (const p of snapshot.products) {
    if (available(p) <= 0) continue;
    totalAvailable++;
    const cat = p.category || 'General';
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const makePill = (key, name, count) => {
    const btn = el('button', null, 'cat-pill' + (activeCategory === key ? ' active' : ''));
    btn.type = 'button';
    btn.append(el('span', name), el('span', String(count), 'cat-count'));
    btn.onclick = () => {
      activeCategory = key;
      renderCategories();
      renderResults();
      $('search').focus();
    };
    return btn;
  };
  bar.append(makePill('__all__', t('allProducts'), totalAvailable));
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [cat, count] of sorted) {
    bar.append(makePill(cat, cat, count));
  }
}

function renderResults() {
  if (!snapshot) return;
  const query = $('search').value.trim().toLowerCase();
  const results = $('results');
  results.replaceChildren();

  const showPrompt = !query && activeCategory === '__all__';
  $('search-prompt').hidden = !showPrompt;
  if (showPrompt) return;

  const matches = snapshot.products
    .filter(p => {
      if (available(p) <= 0) return false;
      if (activeCategory !== '__all__' && (p.category || 'General') !== activeCategory) return false;
      if (!query) return true;
      return [p.name, p.nameSi, p.nameTa, p.sku, p.barcode].some(v => v && v.toLowerCase().includes(query));
    })
    .sort((a, b) => {
      if (!query) return label(a).localeCompare(label(b));
      const aExact = (a.sku && a.sku.toLowerCase() === query) || (a.barcode && a.barcode.toLowerCase() === query) ? 0
        : (a.sku && a.sku.toLowerCase().endsWith(query)) || (a.barcode && a.barcode.toLowerCase().endsWith(query)) ? 1 : 2;
      const bExact = (b.sku && b.sku.toLowerCase() === query) || (b.barcode && b.barcode.toLowerCase() === query) ? 0
        : (b.sku && b.sku.toLowerCase().endsWith(query)) || (b.barcode && b.barcode.toLowerCase().endsWith(query)) ? 1 : 2;
      return aExact - bExact || label(a).localeCompare(label(b));
    })
    .slice(0, 40);

  for (const product of matches) {
    const button = el('button', null, 'prod-btn');
    button.type = 'button';
    const metaLeft = [product.sku || product.barcode || '', `${qtyFmt(available(product))} ${product.unit || 'pcs'}`].filter(Boolean).join(' · ');
    const meta = el('div', null, 'prod-meta');
    meta.append(el('span', metaLeft), el('span', money(product.sellPrice), 'prod-price'));
    button.append(el('span', label(product), 'prod-name'), meta);
    button.onclick = () => add(product);
    results.append(button);
  }
  if (!matches.length) results.append(el('p', t('noMatch'), 'no-match'));
}

function renderRecent() {
  const wrap = $('recent-wrap');
  const list = $('recent-list');
  list.replaceChildren();
  if (!pending.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  $('recent-count').textContent = String(pending.length);
  for (const sale of [...pending].reverse().slice(0, 6)) {
    const row = el('div', null, 'recent-row');
    const left = el('div');
    const shortNo = 'OFF-' + sale.id.replace(/^sale-/, '').slice(0, 8).toUpperCase();
    left.append(
      el('div', shortNo, 'recent-id'),
      el('div', new Date(sale.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + sale.payload.lines.length + ' items', 'recent-sub'),
    );
    const right = el('div', null, 'recent-right');
    const amt = sale.payload.tenders?.[0]?.amount ?? 0;
    const btn = el('button', t('reprint'), 'recent-btn');
    btn.type = 'button';
    btn.onclick = () => openReceiptFromSale(sale);
    right.append(el('span', money(amt), 'recent-amt'), btn);
    row.append(left, right);
    list.append(row);
  }
}

function renderCart() {
  const list = $('cart');
  list.replaceChildren();
  // Latest scanned item shown at top
  const entries = [...cart.entries()].reverse();
  for (const [id, qty] of entries) {
    const product = products.get(id);
    if (!product) continue;
    const row = el('div', null, 'cart-line');

    const info = el('div');
    info.append(
      el('div', label(product), 'cart-item-name'),
      el('div', `${money(product.sellPrice)} / ${product.unit || 'pcs'}`, 'cart-item-unit'),
    );

    const stepper = el('div', null, 'qty-stepper');
    const minus = el('button', '−', 'qty-btn');
    minus.type = 'button';
    minus.disabled = saving;
    minus.onclick = () => {
      const step = product.unit === 'kg' ? 0.25 : 1;
      const next = Math.round((qty - step) * 1000) / 1000;
      if (next > 0) cart.set(id, next); else cart.delete(id);
      render();
    };
    const input = el('input', null, 'qty-input');
    input.type = 'number';
    input.disabled = saving;
    input.min = '0';
    input.step = 'any';
    input.max = String(available(product));
    input.value = String(qty);
    input.setAttribute('aria-label', label(product));
    input.onchange = () => {
      const next = Math.max(0, Math.min(available(product), Number(input.value) || 0));
      if (next > 0) cart.set(id, next); else cart.delete(id);
      render();
    };
    const plus = el('button', '+', 'qty-btn');
    plus.type = 'button';
    plus.disabled = saving;
    plus.onclick = () => {
      const step = product.unit === 'kg' ? 0.25 : 1;
      const next = Math.min(available(product), Math.round((qty + step) * 1000) / 1000);
      cart.set(id, next);
      render();
    };
    stepper.append(minus, input, plus);

    const right = el('div', null, 'line-right');
    const remove = el('button', '✕', 'remove-btn');
    remove.type = 'button';
    remove.disabled = saving;
    remove.onclick = () => { cart.delete(id); render(); };
    right.append(el('span', money(product.sellPrice * qty), 'line-total'), remove);

    row.append(info, stepper, right);
    list.append(row);
  }
  if (!cart.size) list.append(el('div', t('empty'), 'cart-empty'));

  const amounts = total();
  $('items-total').textContent = money(amounts.gross);
  $('total').textContent = money(amounts.net);
  $('change-amount').textContent = money(amounts.change);
  $('save').disabled = saving || !cart.size || amounts.net <= 0 || !amounts.cashValid || !snapshot || Date.now() >= snapshot.expiresAt;
  for (const id of ['new-bill', 'lock', 'search', 'discount', 'cash-received']) $(id).disabled = saving;
  $('cash-received').setAttribute('aria-invalid', String(!amounts.cashValid));
  $('cash-shortfall').hidden = amounts.cashValid;
  $('cash-shortfall').textContent = t('cashShortfall');
  $('preview-bill').disabled = !cart.size || amounts.net <= 0;
  $('last-bill').disabled = !lastReceipt && !pending.length;
}

function render() {
  renderResults();
  renderCart();
  renderRecent();
}

function status() {
  const pill = $('pending-pill');
  if (pending.length > 0) {
    pill.hidden = false;
    pill.textContent = `${pending.length} ${t('pending')}`;
  } else {
    pill.hidden = true;
  }
  $('status').textContent = `${t('offline')} · ${pending.length} ${t('pending')}`;
}

function renderThermalReceipt(rcp) {
  const body = $('receipt-body');
  body.replaceChildren();

  const head = el('div', null, 'rcp-head');
  head.append(el('p', snapshot?.shopName || 'LakBiz', 'rcp-shop'));
  if (snapshot?.shopAddress) head.append(el('p', snapshot.shopAddress, 'rcp-addr'));
  if (snapshot?.shopPhone) head.append(el('p', 'Phone : ' + snapshot.shopPhone, 'rcp-addr'));
  body.append(head);

  const meta = el('div', null, 'rcp-meta');
  const r1 = el('div', null, 'rcp-meta-row');
  r1.append(el('span', t('rcpBillNo')), el('span', rcp.billNo, 'rcp-mono'));
  const dt = new Date(rcp.createdAt);
  const r2 = el('div', null, 'rcp-meta-row');
  r2.append(
    el('span', dt.toLocaleDateString('en-CA'), 'rcp-mono'),
    el('span', dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), 'rcp-mono'),
  );
  meta.append(r1, r2);
  body.append(meta);

  const table = el('table', null, 'rcp-table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  hr.append(el('th', t('rcpQty')), el('th', t('rcpMrp')), el('th', t('rcpPrice')), el('th', t('rcpVal')));
  thead.append(hr);
  table.append(thead);

  const tbody = document.createElement('tbody');
  let itemCount = 0;
  for (const line of rcp.lines) {
    itemCount += line.qty;
    const trName = document.createElement('tr');
    const tdName = el('td', line.name, 'rcp-item-name');
    tdName.colSpan = 4;
    trName.append(tdName);
    tbody.append(trName);

    const trNums = el('tr', null, 'rcp-item-nums');
    trNums.append(
      el('td', qtyFmt(line.qty)),
      el('td', num2(line.mrp || line.unitPrice)),
      el('td', num2(line.unitPrice)),
      el('td', num2(line.qty * line.unitPrice)),
    );
    tbody.append(trNums);
  }
  table.append(tbody);
  body.append(table);

  const totals = el('div', null, 'rcp-totals');
  const addRow = (k, v, cls) => {
    const r = el('div', null, 'rcp-tot-row' + (cls ? ' ' + cls : ''));
    r.append(el('span', k), el('span', v, 'rcp-mono'));
    totals.append(r);
  };
  addRow(t('rcpBillVal'), num2(rcp.gross));
  if (rcp.discount > 0) addRow(t('discountShort'), '-' + num2(rcp.discount));
  addRow(t('rcpTotal'), num2(rcp.net), 'grand');
  addRow(t('rcpPaid'), num2(rcp.cashIn || rcp.net));
  addRow(t('rcpChange'), num2(rcp.change || 0));
  body.append(totals);

  const sav = el('div', null, 'rcp-savings');
  sav.append(el('span', t('rcpSavings')), el('span', num2(rcp.savings || 0), 'rcp-mono'));
  body.append(sav);

  const foot = el('div', null, 'rcp-foot');
  foot.append(
    el('div', `${t('rcpItems')}: ${qtyFmt(itemCount)}`),
    el('div', t('rcpProvisional')),
    el('div', t('rcpThanks')),
  );
  body.append(foot);

  $('receipt').hidden = false;
}

function openReceiptFromSale(sale, cashInOverride) {
  const lines = sale.payload.lines.map(l => {
    const prod = products.get(l.productId);
    return {
      name: prod ? label(prod) : l.productId,
      qty: l.qty,
      unitPrice: l.unitPrice,
      mrp: prod?.mrp || l.unitPrice,
    };
  });
  const gross = lines.reduce((s, l) => s + cents(l.qty * l.unitPrice), 0) / 100;
  const mrpSavings = lines.reduce((s, l) => s + Math.max(0, (l.mrp - l.unitPrice) * l.qty), 0);
  const discount = sale.payload.discount || 0;
  const net = sale.payload.tenders[0].amount;
  const cashIn = cashInOverride && cashInOverride >= net ? cashInOverride : net;
  const change = Math.round(Math.max(0, cashIn - net) * 100) / 100;
  const rcp = {
    billNo: 'OFF-' + sale.id.replace(/^sale-/, '').slice(0, 8).toUpperCase(),
    createdAt: sale.createdAt,
    lines,
    gross,
    discount,
    net,
    cashIn,
    change,
    savings: Math.round((mrpSavings + discount) * 100) / 100,
  };
  lastReceipt = rcp;
  renderThermalReceipt(rcp);
}

async function load() {
  try {
    snapshot = await readSnapshot();
    if (!snapshot || snapshot.expiresAt <= Date.now()) throw new Error('Expired');
    products = new Map(snapshot.products.map(product => [product.id, product]));
    pending = await listSales(snapshot.orgId, snapshot.userId);
    updateReserved();
    $('shop').textContent = snapshot.shopName;
    $('workspace').hidden = false;
    $('unavailable').hidden = true;
    status();
    renderCategories();
    render();
    $('search').focus();
  } catch {
    snapshot = undefined;
    $('shop').textContent = 'LakBiz';
    $('workspace').hidden = true;
    $('unavailable').hidden = false;
    $('status').textContent = t('locked');
  }
}

$('language').onchange = () => {
  lang = $('language').value;
  try { localStorage.setItem('lakbiz-locale', lang); } catch {}
  localize();
  if (snapshot) { status(); renderCategories(); render(); } else $('status').textContent = t('locked');
};

$('search').oninput = renderResults;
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

$('new-bill').onclick = () => {
  if (saving) return;
  cart.clear();
  $('discount').value = '0';
  $('cash-received').value = '';
  $('search').value = '';
  render();
  $('search').focus();
};

$('discount').oninput = renderCart;
$('cash-received').oninput = renderCart;

$('preview-bill').onclick = () => {
  if (!cart.size) return;
  const amounts = total();
  const lines = [...cart].map(([productId, qty]) => {
    const prod = products.get(productId);
    return {
      name: prod ? label(prod) : productId,
      qty,
      unitPrice: prod?.sellPrice ?? 0,
      mrp: prod?.mrp || prod?.sellPrice || 0,
    };
  });
  renderThermalReceipt({
    billNo: 'PREVIEW',
    createdAt: new Date().toISOString(),
    lines,
    gross: amounts.gross,
    discount: amounts.discount,
    net: amounts.net,
    cashIn: amounts.cashIn || amounts.net,
    change: amounts.change,
    savings: amounts.savings,
  });
};

$('last-bill').onclick = () => {
  if (lastReceipt) renderThermalReceipt(lastReceipt);
  else if (pending.length) openReceiptFromSale(pending[pending.length - 1]);
};

$('save').onclick = async () => {
  if (saving || !cart.size || !snapshot || !total().cashValid || total().net <= 0) return;
  saving = true;
  renderCart();
  let committed = false;
  try {
    const id = 'sale-' + crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const amounts = total();
    const lines = [...cart].map(([productId, qty]) => ({
      productId,
      qty,
      unitPrice: products.get(productId).sellPrice,
    }));
    const payload = {
      saleId: id,
      discount: amounts.discount,
      lines,
      tenders: [{ id: id + '-tender-1', kind: 'cash', amount: amounts.net }],
    };
    const savedSale = await enqueueSale({ id, orgId: snapshot.orgId, userId: snapshot.userId, createdAt, payload });
    // Once IndexedDB commits, this is no longer an editable checkout.
    // Clear before any receipt rendering, storage read or notification can fail.
    committed = true;
    cart.clear();
    $('discount').value = '0';
    $('cash-received').value = '';
    pending = [...pending.filter(sale => sale.id !== savedSale.id), savedSale];
    updateReserved();
    signal();
    status();
    $('status').textContent = `${t('saved')} · ${pending.length} ${t('pending')}`;
    openReceiptFromSale(savedSale, amounts.cashIn);
    pending = await listSales(snapshot.orgId, snapshot.userId);
    updateReserved();
  } catch (error) {
    $('status').textContent = committed ? t('savedReceiptWarning') : (error.message || '') + ' ' + t('failed');
  } finally {
    saving = false;
    renderCategories();
    render();
  }
};

$('print').onclick = () => { window.print(); };
$('dismiss').onclick = () => { $('receipt').hidden = true; $('search').focus(); void reconnect(); };

$('lock').onclick = async () => {
  if (saving) return;
  if (cart.size && !confirm(t('discard'))) return;
  try {
    await clearSnapshot();
    snapshot = undefined;
    cart.clear();
    $('receipt').hidden = true;
    await load();
    signal();
  } catch {
    $('status').textContent = t('failed');
  }
};

window.addEventListener('keydown', event => {
  if (!snapshot) return;
  if (!$('receipt').hidden) {
    if (event.key === 'Escape') { event.preventDefault(); $('dismiss').click(); }
    else if (event.key === 'Enter') { event.preventDefault(); $('print').click(); }
    return;
  }
  if (event.key === 'F2') { event.preventDefault(); $('search').focus(); $('search').select(); }
  else if (event.key === 'F9' && !$('save').disabled) { event.preventDefault(); $('save').click(); }
});

async function reconnect() {
  if (!navigator.onLine || cart.size || saving || !snapshot || !$('receipt').hidden) return;
  try {
    const response = await fetch('/lakbiz/sales', { cache: 'no-store', redirect: 'manual' });
    if (response.ok && !response.redirected && response.type !== 'opaqueredirect' &&
        response.headers.get('content-type')?.includes('text/html')) {
      location.replace('/lakbiz/sales');
    }
  } catch {}
}

window.addEventListener('online', reconnect);
window.setInterval(() => {
  if (snapshot && Date.now() >= snapshot.expiresAt && !saving) void load();
  else void reconnect();
}, 30000);

$('return').onclick = event => { if (cart.size && !confirm(t('leave'))) event.preventDefault(); };

localize();
$('status').textContent = t('checking');
await load();
