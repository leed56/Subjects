import { describe, expect, it } from "vitest";
import {
  BinaryBitmap,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
  DecodeHintType,
  BarcodeFormat as ZxFormat,
} from "@zxing/library";
import {
  CODE128_PATTERNS,
  chooseBarcodeFormat,
  code128Values,
  ean13CheckDigit,
  encodeBarcode,
  encodeEan13,
  findDuplicateBarcodes,
  generateInternalBarcode,
  generateInternalBarcodes,
  isValidEan13,
  modulesToLuminance,
  validateBarcode,
} from "./barcode";

function scan(modules: number[]): string {
  const { data, width, height } = modulesToLuminance(modules, { scale: 3, heightPx: 80 });
  const source = new RGBLuminanceSource(data, width, height);
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [ZxFormat.EAN_13, ZxFormat.CODE_128]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

describe("EAN-13", () => {
  it("computes and validates check digits for known codes", () => {
    expect(ean13CheckDigit("400638133393")).toBe(1);
    expect(isValidEan13("4006381333931")).toBe(true);
    expect(isValidEan13("4006381333932")).toBe(false);
    expect(isValidEan13("123")).toBe(false);
  });

  it("encodes to 95 modules with guard patterns", () => {
    const modules = encodeEan13("4006381333931");
    expect(modules).toHaveLength(95);
    expect(modules.slice(0, 3)).toEqual([1, 0, 1]);
    expect(modules.slice(45, 50)).toEqual([0, 1, 0, 1, 0]);
    expect(modules.slice(92)).toEqual([1, 0, 1]);
  });

  it("scans back to the same value with a real decoder", () => {
    for (const code of ["4006381333931", "2000000000012".slice(0, 12) + ean13CheckDigit("200000000001")]) {
      expect(scan(encodeBarcode(String(code)).modules)).toBe(String(code));
    }
  });
});

describe("Code 128", () => {
  it("has a structurally valid symbol table", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.slice(0, 106).forEach((p) => {
      expect(p).toHaveLength(6);
      expect(Array.from(p).reduce((s, c) => s + Number(c), 0)).toBe(11);
    });
    expect(Array.from(CODE128_PATTERNS[106]).reduce((s, c) => s + Number(c), 0)).toBe(13);
  });

  it("computes the modulo-103 checksum", () => {
    // Start B (104) + 'A' (33) * 1 = 137 % 103 = 34
    expect(code128Values("A")).toEqual([104, 33, 34, 106]);
  });

  it("scans back SKUs and alphanumeric codes with a real decoder", () => {
    for (const value of ["GRC-ONI-001", "SKU12345", "abc XYZ-09", "7"]) {
      expect(chooseBarcodeFormat(value)).toBe("code128");
      expect(scan(encodeBarcode(value).modules)).toBe(value);
    }
  });
});

describe("internal barcode generation", () => {
  it("creates valid, unique EAN-13 codes and never reuses existing ones", () => {
    const first = generateInternalBarcode([]);
    expect(isValidEan13(first)).toBe(true);
    expect(first.startsWith("20")).toBe(true);
    const next = generateInternalBarcode([first, "4792024001750", "SKU-1"]);
    expect(next).not.toBe(first);
    expect(isValidEan13(next)).toBe(true);
  });

  it("continues after the highest existing internal sequence", () => {
    const batch = generateInternalBarcodes([], 5);
    expect(new Set(batch).size).toBe(5);
    const more = generateInternalBarcodes(batch, 2);
    expect(more.some((c) => batch.includes(c))).toBe(false);
  });

  it("preserves manufacturer barcodes: they are never regenerated or altered", () => {
    const manufacturer = "4792024001750";
    expect(generateInternalBarcodes([manufacturer], 3)).not.toContain(manufacturer);
  });
});

describe("validation", () => {
  it("rejects empty, unsupported and duplicate barcodes", () => {
    expect(validateBarcode("  ", [])).toEqual({ ok: false, reason: "empty" });
    expect(validateBarcode("සිංහල", [])).toEqual({ ok: false, reason: "unsupported" });
    expect(validateBarcode("4006381333931", ["4006381333931"])).toEqual({ ok: false, reason: "duplicate" });
    expect(validateBarcode("4006381333931", [])).toEqual({ ok: true, format: "ean13" });
  });

  it("finds duplicate barcodes across products", () => {
    const dupes = findDuplicateBarcodes([
      { id: "a", barcode: "111" },
      { id: "b", barcode: " 111 " },
      { id: "c", barcode: "222" },
      { id: "d" },
    ]);
    expect(Array.from(dupes.entries())).toEqual([["111", ["a", "b"]]]);
  });
});
