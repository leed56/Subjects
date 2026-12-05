"use client";

import { useEffect, useRef } from "react";

/**
 * Global keyboard-wedge listener for USB / 2.4GHz wireless / Bluetooth PC barcode scanners.
 *
 * Hardware scanners type characters in rapid bursts (<45ms between keys) and terminate
 * with Enter. This hook ignores normal human typing and ignores focus inside text inputs,
 * textareas, selects, or contentEditable elements so regular form entry is never disrupted.
 */
export function useHardwareBarcodeScanner({
  enabled,
  onScan,
  minLength = 5,
  maxInterKeyMs = 60,
}: {
  enabled: boolean;
  onScan: (barcode: string) => void;
  minLength?: number;
  maxInterKeyMs?: number;
}) {
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;

    let buffer = "";
    let lastKeyAt = 0;

    const reset = () => {
      buffer = "";
      lastKeyAt = 0;
    };

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      return target.isContentEditable;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) {
        reset();
        return;
      }

      const now = performance.now();
      if (lastKeyAt > 0 && now - lastKeyAt > maxInterKeyMs) {
        buffer = "";
      }

      if (event.key === "Enter") {
        const scanned = buffer.trim();
        reset();
        if (scanned.length >= minLength) {
          event.preventDefault();
          onScanRef.current(scanned);
        }
        return;
      }

      if (event.key.length === 1) {
        buffer += event.key;
        lastKeyAt = now;
      } else if (event.key !== "Shift") {
        reset();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, minLength, maxInterKeyMs]);
}
