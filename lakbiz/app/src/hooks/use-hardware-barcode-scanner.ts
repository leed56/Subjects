"use client";

import { useEffect, useRef } from "react";

/**
 * Heuristic for whether the current device is a desktop/laptop PC counter where a
 * USB/wireless/Bluetooth presentation scanner (e.g. Zebra DS9308) should be the
 * default rather than automatically popping open a webcam modal.
 */
export function isDesktopHardwareScannerPreferred(): boolean {
  if (typeof window === "undefined") return false;
  const finePointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: fine)").matches;
  const wideViewport = window.innerWidth >= 900;
  return finePointer && wideViewport;
}

/**
 * Global keyboard-wedge listener for USB / 2.4GHz wireless / Bluetooth PC barcode scanners
 * (e.g. Zebra DS9308, Honeywell, Symbol, generic HID guns).
 *
 * Hardware scanners type characters in rapid bursts (<65ms between keys) and terminate
 * with Enter.
 * - Ignores normal human typing and ignores regular form inputs/textareas/selects.
 * - For explicitly opted-in search inputs (`allowInsideInputIds`, e.g. POS Search),
 *   rapid hardware bursts ARE intercepted so cashiers never have to click out of the
 *   search bar before scanning with a Zebra presentation scanner.
 */
export function useHardwareBarcodeScanner({
  enabled,
  onScan,
  minLength = 5,
  maxInterKeyMs = 95,
  allowInsideInputIds = [],
}: {
  enabled: boolean;
  onScan: (barcode: string) => void;
  minLength?: number;
  maxInterKeyMs?: number;
  allowInsideInputIds?: string[];
}) {
  const onScanRef = useRef(onScan);
  const allowedIdsKey = allowInsideInputIds.join(",");

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;

    const allowedIds = new Set(allowedIdsKey ? allowedIdsKey.split(",") : []);
    let buffer = "";
    let lastKeyAt = 0;
    let startedInAllowedInput = false;

    const reset = () => {
      buffer = "";
      lastKeyAt = 0;
      startedInAllowedInput = false;
    };

    const getTargetKind = (target: EventTarget | null): "non_editable" | "allowed_input" | "blocked_editable" => {
      if (!(target instanceof HTMLElement)) return "non_editable";
      const tag = target.tagName;
      if (tag === "INPUT" && target.id && allowedIds.has(target.id)) {
        return "allowed_input";
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
        return "blocked_editable";
      }
      return "non_editable";
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const kind = getTargetKind(event.target);
      if (kind === "blocked_editable") {
        reset();
        return;
      }

      const now = performance.now();
      if (lastKeyAt > 0 && now - lastKeyAt > maxInterKeyMs) {
        buffer = "";
        startedInAllowedInput = false;
      }

      if (event.key === "Enter") {
        const scanned = buffer.trim();
        const fromAllowed = startedInAllowedInput || kind === "allowed_input";
        reset();
        if (scanned.length >= minLength) {
          event.preventDefault();
          event.stopPropagation();
          // If the scanner burst landed inside an allowed search input, clear it cleanly
          // so the search box doesn't stay stuck filtering by the scanned barcode.
          if (fromAllowed && event.target instanceof HTMLInputElement) {
            event.target.value = "";
            event.target.dispatchEvent(new Event("input", { bubbles: true }));
          }
          onScanRef.current(scanned);
        }
        return;
      }

      if (event.key.length === 1) {
        if (buffer.length === 0) {
          startedInAllowedInput = kind === "allowed_input";
        }
        buffer += event.key;
        lastKeyAt = now;
      } else if (event.key !== "Shift") {
        reset();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [enabled, minLength, maxInterKeyMs, allowedIdsKey]);
}
