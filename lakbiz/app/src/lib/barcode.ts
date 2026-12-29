/**
 * Barcode generation, validation and symbol encoding (EAN-13 and Code 128).
 *
 * Pure functions only: no DOM, no network. Uniqueness is checked against the
 * barcodes/SKUs the caller already holds; the database additionally enforces
 * per-organisation barcode uniqueness (product identifier guard migration), so
 * a concurrent assignment on another device fails safely and can be retried.
 */

export type BarcodeFormat = "ean13" | "code128";

/** GS1 "restricted circulation" prefix reserved for in-store/internal use. */
export const INTERNAL_BARCODE_PREFIX = "20";

export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error("EAN-13 body must be 12 digits.");
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/** Printable ASCII (32-126) is the Code 128 subset B character set. */
export function isCode128Encodable(value: string): boolean {
  return value.length > 0 && value.length <= 48 && /^[\x20-\x7e]+$/.test(value);
}

export function normalizeBarcode(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function chooseBarcodeFormat(code: string): BarcodeFormat | null {
  if (isValidEan13(code)) return "ean13";
  return isCode128Encodable(code) ? "code128" : null;
}

function internalSequence(code: string): number | null {
  if (!isValidEan13(code) || !code.startsWith(INTERNAL_BARCODE_PREFIX)) return null;
  return Number(code.slice(2, 12));
}

/**
 * Next unused internal EAN-13 (prefix 20 + 10-digit sequence + check digit).
 * `existing` should contain every barcode and SKU known for the organisation so
 * manufacturer barcodes are never reused or altered.
 */
export function generateInternalBarcode(existing: Iterable<string>): string {
  const taken = new Set<string>();
  let max = 0;
  for (const raw of existing) {
    const code = normalizeBarcode(raw);
    if (!code) continue;
    taken.add(code);
    const seq = internalSequence(code);
    if (seq !== null && seq > max) max = seq;
  }
  for (let seq = max + 1; seq <= 9_999_999_999; seq += 1) {
    const body = `${INTERNAL_BARCODE_PREFIX}${String(seq).padStart(10, "0")}`;
    const code = `${body}${ean13CheckDigit(body)}`;
    if (!taken.has(code)) return code;
  }
  throw new Error("Internal barcode range exhausted.");
}

/** Reserve several barcodes in one pass so a batch never contains duplicates. */
export function generateInternalBarcodes(existing: Iterable<string>, count: number): string[] {
  const pool = new Set<string>(Array.from(existing, normalizeBarcode).filter(Boolean));
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const code = generateInternalBarcode(pool);
    pool.add(code);
    out.push(code);
  }
  return out;
}

export type BarcodeValidation = { ok: true; format: BarcodeFormat } | { ok: false; reason: "empty" | "unsupported" | "duplicate" };

export function validateBarcode(code: string, others: Iterable<string>): BarcodeValidation {
  const value = normalizeBarcode(code);
  if (!value) return { ok: false, reason: "empty" };
  const format = chooseBarcodeFormat(value);
  if (!format) return { ok: false, reason: "unsupported" };
  for (const other of others) if (normalizeBarcode(other) === value) return { ok: false, reason: "duplicate" };
  return { ok: true, format };
}

/** Barcodes (case-sensitive) that appear on more than one product. */
export function findDuplicateBarcodes(items: Array<{ id: string; barcode?: string }>): Map<string, string[]> {
  const byCode = new Map<string, string[]>();
  for (const item of items) {
    const code = normalizeBarcode(item.barcode);
    if (!code) continue;
    byCode.set(code, [...(byCode.get(code) ?? []), item.id]);
  }
  for (const [code, ids] of byCode) if (ids.length < 2) byCode.delete(code);
  return byCode;
}

// ---------------------------------------------------------------- EAN-13

const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** 95 modules: 1 = bar, 0 = space (quiet zones are added by the renderer). */
export function encodeEan13(code: string): number[] {
  if (!isValidEan13(code)) throw new Error("Invalid EAN-13 barcode.");
  const parity = EAN_PARITY[Number(code[0])];
  let bits = "101";
  for (let i = 0; i < 6; i += 1) {
    const digit = Number(code[i + 1]);
    bits += parity[i] === "L" ? EAN_L[digit] : EAN_G[digit];
  }
  bits += "01010";
  for (let i = 7; i < 13; i += 1) bits += EAN_R[Number(code[i])];
  bits += "101";
  return Array.from(bits, Number);
}

// -------------------------------------------------------------- Code 128

/** Bar/space widths for symbol values 0-105 plus the stop pattern (106). */
export const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

const CODE128_START_B = 104;
const CODE128_STOP = 106;

export function code128Values(value: string): number[] {
  if (!isCode128Encodable(value)) throw new Error("Value cannot be encoded as Code 128.");
  const symbols = Array.from(value, (ch) => ch.charCodeAt(0) - 32);
  let checksum = CODE128_START_B;
  symbols.forEach((symbol, index) => {
    checksum += symbol * (index + 1);
  });
  return [CODE128_START_B, ...symbols, checksum % 103, CODE128_STOP];
}

export function encodeCode128(value: string): number[] {
  const modules: number[] = [];
  for (const symbol of code128Values(value)) {
    const widths = CODE128_PATTERNS[symbol];
    let bar = 1;
    for (const w of widths) {
      for (let i = 0; i < Number(w); i += 1) modules.push(bar);
      bar = bar ? 0 : 1;
    }
  }
  return modules;
}

export function encodeBarcode(code: string): { format: BarcodeFormat; modules: number[] } {
  const format = chooseBarcodeFormat(code);
  if (!format) throw new Error("Barcode value is not supported.");
  return { format, modules: format === "ean13" ? encodeEan13(code) : encodeCode128(code) };
}

/** Run-length bars as [startModule, widthModules] pairs for compact SVG output. */
export function moduleRuns(modules: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  modules.forEach((bit, index) => {
    if (bit && start < 0) start = index;
    if (!bit && start >= 0) {
      runs.push([start, index - start]);
      start = -1;
    }
  });
  if (start >= 0) runs.push([start, modules.length - start]);
  return runs;
}

/**
 * Rasterise modules to an 8-bit luminance buffer (quiet zone included). Used to
 * scan a generated symbol back with a real decoder in automated tests.
 */
export function modulesToLuminance(
  modules: number[],
  options: { scale?: number; quietModules?: number; heightPx?: number } = {},
): { data: Uint8ClampedArray; width: number; height: number } {
  const scale = options.scale ?? 3;
  const quiet = options.quietModules ?? 10;
  const height = options.heightPx ?? 60;
  const width = (modules.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(width * height).fill(255);
  modules.forEach((bit, index) => {
    if (!bit) return;
    for (let x = 0; x < scale; x += 1) {
      const px = (quiet + index) * scale + x;
      for (let y = 0; y < height; y += 1) data[y * width + px] = 0;
    }
  });
  return { data, width, height };
}
