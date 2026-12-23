// Shared by the signed-in app and the generic offline checkout page.
// IndexedDB transactions serialize stock reservations across tabs.
const DB = 'lakbiz-local-pos-v1';
let connection;
function open() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('state');
      const sales = db.createObjectStore('sales', { keyPath: 'id' });
      sales.createIndex('orgId', 'orgId');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Local storage is busy. Close other LakBiz tabs and retry.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}
function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction(mode, fn) {
  const db = await open();
  const tx = db.transaction(['state', 'sales'], mode);
  const completed = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Local storage transaction was cancelled.'));
    tx.onerror = () => {};
  });
  try {
    const value = await fn(tx.objectStore('state'), tx.objectStore('sales'));
    await completed;
    return value;
  } catch (error) {
    try { tx.abort(); } catch {}
    await completed.catch(() => {});
    throw error;
  }
}
export function readSnapshot() {
  return transaction('readonly', state => result(state.get('active')));
}
export function readSnapshotRevision() {
  return transaction('readonly', async state => (await result(state.get('revision'))) || 0);
}
async function bumpRevision(state) {
  const old = (await result(state.get('revision'))) || 0;
  await result(state.put(old + 1, 'revision'));
}
export function saveSnapshot(snapshot, expectedRevision) {
  return transaction('readwrite', async (state, sales) => {
    const revision = (await result(state.get('revision'))) || 0;
    if (expectedRevision !== undefined && revision !== expectedRevision) return false;
    const records = await result(sales.index('orgId').getAll(snapshot.orgId));
    if (records.some(sale => sale.status !== 'synced')) {
      // A fresh cloud snapshot might already include an unacknowledged sale.
      // Keep the known baseline (or no access) until all shop bills are resolved,
      // including bills from another login.
      return false;
    }
    await result(state.put(snapshot, 'active'));
    await bumpRevision(state);
    return true;
  });
}
export function clearSnapshot() {
  return transaction('readwrite', async state => { await result(state.delete('active')); await bumpRevision(state); });
}
export function listSales(orgId, userId) {
  return transaction('readonly', async (_state, sales) => {
    const records = await result(sales.index('orgId').getAll(orgId));
    return records.filter(sale => sale.userId === userId && sale.status !== 'synced')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });
}
function moneyCents(value) { return Math.round((value + Number.EPSILON) * 100); }
function validateSnapshot(snapshot, orgId, userId, now) {
  if (!snapshot || snapshot.orgId !== orgId || snapshot.userId !== userId ||
      !Number.isFinite(snapshot.expiresAt) || snapshot.expiresAt <= now) {
    throw new Error('Offline access has expired. Sign in online to continue.');
  }
}
export function enqueueSale(entry, now = Date.now()) {
  return transaction('readwrite', async (state, sales) => {
    const snapshot = await result(state.get('active'));
    const existing = await result(sales.get(entry.id));
    validateSnapshot(snapshot, entry.orgId, entry.userId, now);
    if (existing) {
      if (existing.orgId !== entry.orgId || existing.userId !== entry.userId) throw new Error('Sale ID is already in use.');
      if (JSON.stringify(existing.payload) !== JSON.stringify(entry.payload)) throw new Error('This sale ID already has a different bill.');
      return existing;
    }
    const payload = entry.payload;
    if (!payload || payload.saleId !== entry.id || payload.customerId || payload.customerName ||
        payload.tenders.length !== 1 || payload.tenders[0].kind !== 'cash' ||
        !Number.isFinite(payload.tenders[0].amount) || payload.tenders[0].amount <= 0 ||
        !payload.lines.length) throw new Error('Offline checkout supports walk-in cash sales only.');
    const records = await result(sales.index('orgId').getAll(entry.orgId));
    const reserved = new Map();
    for (const sale of records.filter(sale => sale.status !== 'synced')) {
      for (const line of sale.payload.lines) reserved.set(line.productId, (reserved.get(line.productId) || 0) + line.qty);
    }
    const products = new Map(snapshot.products.map(product => [product.id, product]));
    let grossCents = 0;
    for (const line of payload.lines) {
      const product = products.get(line.productId);
      if (!product) throw new Error('This product requires online checkout or a refreshed catalogue.');
      if (!Number.isFinite(line.qty) || line.qty <= 0 ||
          !Number.isFinite(line.unitPrice) || line.unitPrice !== product.sellPrice ||
          line.variantId || (line.unitIds && line.unitIds.length)) {
        throw new Error('Product or price changed. Refresh the catalogue online before selling.');
      }
      const quantity = (reserved.get(line.productId) || 0) + line.qty;
      if (quantity > product.stockQty + 0.000001) throw new Error('Insufficient locally available stock.');
      reserved.set(line.productId, quantity);
      grossCents += moneyCents(line.qty * line.unitPrice);
    }
    const discount = payload.discount ?? 0;
    const discountCents = moneyCents(discount);
    const tenderCents = moneyCents(payload.tenders[0].amount);
    if (!Number.isFinite(discount) || discount < 0 || discountCents > grossCents ||
        !Number.isSafeInteger(grossCents) || grossCents - discountCents !== tenderCents || tenderCents <= 0) {
      throw new Error('Cash amount does not match the bill.');
    }
    const saved = { ...entry, status: 'pending' };
    await result(sales.add(saved));
    await bumpRevision(state);
    return saved;
  });
}
export function acknowledgeSale(id, billNo) {
  return transaction('readwrite', async (state, sales) => {
    const sale = await result(sales.get(id));
    if (!sale || sale.status === 'synced') return false;
    const snapshot = await result(state.get('active'));
    if (snapshot && snapshot.orgId === sale.orgId && snapshot.userId !== sale.userId) {
      // A previous version could refresh the same shop under a different user
      // while this bill was pending. Its stock baseline is ambiguous.
      await result(state.delete('active'));
    } else if (snapshot && snapshot.orgId === sale.orgId) {
      const quantities = new Map();
      for (const line of sale.payload.lines) quantities.set(line.productId, (quantities.get(line.productId) || 0) + line.qty);
      snapshot.products = snapshot.products.map(product => ({
        ...product, stockQty: Math.max(0, product.stockQty - (quantities.get(product.id) || 0)),
      }));
      await result(state.put(snapshot, 'active'));
    }
    await result(sales.put({ ...sale, status: 'synced', billNo, error: undefined }));
    await bumpRevision(state);
    return true;
  });
}
export function blockSale(id, error) {
  return transaction('readwrite', async (_state, sales) => {
    const sale = await result(sales.get(id));
    if (sale && sale.status !== 'synced') await result(sales.put({ ...sale, status: 'blocked', error }));
  });
}
export function retrySale(id) {
  return transaction('readwrite', async (_state, sales) => {
    const sale = await result(sales.get(id));
    if (sale && sale.status === 'blocked') await result(sales.put({ ...sale, status: 'pending', error: undefined }));
  });
}

export function clearSnapshotForOtherUser(userId) {
  return transaction('readwrite', async state => {
    const snapshot = await result(state.get('active'));
    if (snapshot && snapshot.userId !== userId) { await result(state.delete('active')); await bumpRevision(state); }
  });
}

export function countPendingSales(orgId) {
  return transaction('readonly', async (_state, sales) => {
    const records = await result(sales.index('orgId').getAll(orgId));
    return records.filter(sale => sale.status !== 'synced').length;
  });
}