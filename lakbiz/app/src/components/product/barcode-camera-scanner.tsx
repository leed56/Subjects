"use client";

import { useEffect, useRef, useState } from "react";

type ScannerLocale = "en" | "si" | "ta";
type CameraErrorKey = "unsupported" | "permission" | "noCamera" | "cameraBusy" | "secure";
type ScannerCopy = {
  title: string;
  hint: string;
  idle: string;
  starting: string;
  start: string;
  retry: string;
  close: string;
  flashOn: string;
  flashOff: string;
  zoom2x: string;
  zoom1x: string;
  switchLens: string;
  keepScanningOn: string;
  keepScanningOff: string;
  scannedBadge: string;
} & Record<CameraErrorKey, string>;

const COPY: Record<ScannerLocale, ScannerCopy> = {
  en: {
    title: "Scan product barcode",
    hint: "Point anywhere at the barcode — full screen scans automatically. Use Flash in dim light or 2× Zoom for tiny packs.",
    idle: "Tap Start camera to scan. Your browser will ask for camera permission.",
    starting: "Opening camera…",
    start: "Start camera",
    retry: "Try again",
    close: "Close",
    flashOn: "Flash on",
    flashOff: "Flash",
    zoom2x: "2× Zoom",
    zoom1x: "1× Zoom",
    switchLens: "Switch lens",
    keepScanningOn: "Multi-scan ON",
    keepScanningOff: "Multi-scan",
    scannedBadge: "Added",
    secure: "Camera access needs a secure HTTPS connection. Open LakBiz using its secure link.",
    unsupported: "This browser cannot open a camera. Try an up-to-date browser, use a Bluetooth scanner, or enter the code manually.",
    permission: "Camera access is blocked. Open this site's permissions from the address bar, allow Camera, then tap Try again.",
    noCamera: "No camera was found on this device. Use a camera-enabled device, a Bluetooth scanner, or enter the code manually.",
    cameraBusy: "The camera is busy or unavailable. Close other apps using it, then tap Try again.",
  },
  si: {
    title: "භාණ්ඩයේ තීරු කේතය ස්කෑන් කරන්න",
    hint: "තීරු කේතය ඕනෑම තැනකට යොමු කරන්න — සම්පූර්ණ තිරයෙන්ම වේගයෙන් හඳුනාගනී. අඳුරු තැනකදී ෆ්ලෑෂ් හෝ කුඩා පැකට් සඳහා 2× සූම් භාවිතා කරන්න.",
    idle: "ස්කෑන් කිරීමට “කැමරාව අරඹන්න” තට්ටු කරන්න. බ්‍රවුසරය කැමරා අවසරය විමසයි.",
    starting: "කැමරාව ආරම්භ කරමින්…",
    start: "කැමරාව අරඹන්න",
    retry: "නැවත උත්සාහ කරන්න",
    close: "වසන්න",
    flashOn: "ෆ්ලෑෂ් සක්‍රියයි",
    flashOff: "ෆ්ලෑෂ්",
    zoom2x: "2× සූම්",
    zoom1x: "1× සූම්",
    switchLens: "කැමරාව මාරු",
    keepScanningOn: "අඛණ්ඩ ස්කෑන් ON",
    keepScanningOff: "අඛණ්ඩ ස්කෑන්",
    scannedBadge: "එක් කළා",
    secure: "කැමරාවට HTTPS ආරක්ෂිත සම්බන්ධතාවයක් අවශ්‍යයි. LakBiz ආරක්ෂිත සබැඳියෙන් විවෘත කරන්න.",
    unsupported: "මෙම බ්‍රවුසරයට කැමරාව විවෘත කළ නොහැක. යාවත්කාලීන බ්‍රවුසරයක් හෝ Bluetooth ස්කෑනරයක් භාවිතා කරන්න, නැතහොත් කේතය ඇතුළත් කරන්න.",
    permission: "කැමරා අවසරය අවහිර වී ඇත. ලිපින තීරුව අසල අඩවි අවසර විවෘත කර කැමරාවට අවසර දෙන්න. පසුව නැවත උත්සාහ කරන්න.",
    noCamera: "මෙම උපාංගයේ කැමරාවක් හමු නොවීය. කැමරාවක් ඇති උපාංගයක් හෝ Bluetooth ස්කෑනරයක් භාවිතා කරන්න, නැතහොත් කේතය ඇතුළත් කරන්න.",
    cameraBusy: "කැමරාව වෙනත් යෙදුමකින් භාවිතා වේ හෝ ලබාගත නොහැක. එම යෙදුම වසා නැවත උත්සාහ කරන්න.",
  },
  ta: {
    title: "பொருள் பார்கோடை ஸ்கேன் செய்க",
    hint: "பார்கோடின் மீது எங்கு வேண்டுமானாலும் காட்டுங்கள் — முழுத் திரையும் தானாக ஸ்கேன் செய்யும். குறைந்த ஒளியில் ஃப்ளாஷ் அல்லது 2× ஜூம் பயன்படுத்தவும்.",
    idle: "ஸ்கேன் செய்ய “கேமராவைத் தொடங்கு” என்பதைத் தட்டவும். உலாவி கேமரா அனுமதியைக் கேட்கும்.",
    starting: "கேமரா தொடங்குகிறது…",
    start: "கேமராவைத் தொடங்கு",
    retry: "மீண்டும் முயற்சி செய்க",
    close: "மூடு",
    flashOn: "ஃப்ளாஷ் ஆன்",
    flashOff: "ஃப்ளாஷ்",
    zoom2x: "2× ஜூம்",
    zoom1x: "1× ஜூம்",
    switchLens: "கேமரா மாற்று",
    keepScanningOn: "தொடர் ஸ்கேன் ON",
    keepScanningOff: "தொடர் ஸ்கேன்",
    scannedBadge: "சேர்க்கப்பட்டது",
    secure: "கேமராவுக்கு HTTPS பாதுகாப்பான இணைப்பு தேவை. பாதுகாப்பான இணைப்பில் LakBiz-ஐத் திறக்கவும்.",
    unsupported: "இந்த உலாவியால் கேமராவைத் திறக்க முடியவில்லை. புதுப்பிக்கப்பட்ட உலாவி அல்லது Bluetooth ஸ்கேனரைப் பயன்படுத்தவும், அல்லது குறியீட்டை உள்ளிடவும்.",
    permission: "கேமரா அனுமதி தடுக்கப்பட்டுள்ளது. முகவரிப் பட்டியில் இந்த தளத்தின் அனுமதிகளைத் திறந்து கேமராவை அனுமதிக்கவும்; பின்னர் மீண்டும் முயற்சிக்கவும்.",
    noCamera: "இந்த சாதனத்தில் கேமரா இல்லை. கேமரா உள்ள சாதனம் அல்லது Bluetooth ஸ்கேனரைப் பயன்படுத்தவும், அல்லது குறியீட்டை உள்ளிடவும்.",
    cameraBusy: "கேமரா வேறு செயலியால் பயன்படுத்தப்படுகிறது அல்லது கிடைக்கவில்லை. அந்த செயலியை மூடி மீண்டும் முயற்சிக்கவும்.",
  },
};

type ReaderControls = { stop: () => void };

type NativeBarcodeResult = { rawValue?: string };
type NativeBarcodeDetector = {
  detect: (source: HTMLVideoElement) => Promise<NativeBarcodeResult[]>;
};
type NativeBarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

type ExtendedTrackCapabilities = MediaTrackCapabilities & {
  torch?: boolean;
  focusMode?: string[];
  zoom?: { min?: number; max?: number; step?: number };
};

const NATIVE_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
  "qr_code",
];

function cameraErrorKey(error: unknown): CameraErrorKey {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name ?? "")
      : "";

  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "noCamera";
  if (name === "NotReadableError" || name === "TrackStartError") return "cameraBusy";
  if (name === "NotAllowedError" || name === "SecurityError") return "permission";
  return "unsupported";
}

function getNativeBarcodeDetectorCtor(): NativeBarcodeDetectorCtor | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === "function" ? ctor : null;
}

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 1480;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
    window.setTimeout(() => void ctx.close(), 180);
  } catch {
    // Ignore audio errors on restricted devices.
  }
}

export function BarcodeCameraScanner({
  locale,
  onDetected,
  onClose,
  allowContinuous = false,
}: {
  locale: string;
  onDetected: (value: string, options?: { keepOpen?: boolean }) => void;
  onClose: () => void;
  allowContinuous?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<ReaderControls | null>(null);
  const nativeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const detectedRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  const [status, setStatus] = useState<"idle" | "starting" | "scanning" | "error">("idle");
  const [error, setError] = useState<CameraErrorKey | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [rearDevices, setRearDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [continuousMode, setContinuousMode] = useState(false);
  const continuousModeRef = useRef(false);
  const [lastScannedBanner, setLastScannedBanner] = useState<string | null>(null);

  const copy = COPY[locale === "si" || locale === "ta" ? locale : "en"];

  useEffect(() => {
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onClose, onDetected]);

  useEffect(() => {
    continuousModeRef.current = allowContinuous && continuousMode;
  }, [allowContinuous, continuousMode]);

  const stopActiveSession = () => {
    if (nativeTimerRef.current !== null) {
      window.clearTimeout(nativeTimerRef.current);
      nativeTimerRef.current = null;
    }
    controlsRef.current?.stop();
    controlsRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setTorchOn(false);
    setZoomed(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("keydown", onKeyDown);
      stopActiveSession();
    };
  }, []);

  const handleSuccessfulDecode = (rawValue: string): boolean => {
    const value = rawValue.trim();
    if (!value) return false;
    if (continuousModeRef.current) {
      const now = Date.now();
      if (lastScanRef.current.code === value && now - lastScanRef.current.at < 1100) {
        return false;
      }
      lastScanRef.current = { code: value, at: now };
      playScanBeep();
      try {
        navigator.vibrate?.(60);
      } catch {
        // Ignore vibration errors on unsupported browsers.
      }
      setLastScannedBanner(value);
      window.setTimeout(() => {
        setLastScannedBanner((curr) => (curr === value ? null : curr));
      }, 1500);
      onDetectedRef.current(value, { keepOpen: true });
      return false;
    }
    if (detectedRef.current) return true;
    detectedRef.current = true;
    playScanBeep();
    try {
      navigator.vibrate?.(60);
    } catch {
      // Ignore vibration errors on unsupported browsers.
    }
    stopActiveSession();
    onDetectedRef.current(value, { keepOpen: false });
    return true;
  };

  const applyTrackCapabilities = async (stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!track) return;

    const capabilities = (typeof track.getCapabilities === "function"
      ? track.getCapabilities()
      : {}) as ExtendedTrackCapabilities;

    setTorchSupported(Boolean(capabilities.torch));
    if (
      capabilities.zoom &&
      typeof capabilities.zoom.min === "number" &&
      typeof capabilities.zoom.max === "number" &&
      capabilities.zoom.max >= 1.5
    ) {
      setZoomRange({ min: capabilities.zoom.min, max: capabilities.zoom.max });
    } else {
      setZoomRange(null);
    }

    // Request continuous autofocus when supported — fixes soft-focus close-ups on Android.
    if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes("continuous")) {
      try {
        await track.applyConstraints({
          advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
        });
      } catch {
        // Ignore if device refuses continuous focus constraint.
      }
    }
  };

  const startZxingFallback = async (stream: MediaStream, video: HTMLVideoElement) => {
    const [
      { BrowserMultiFormatReader },
      { BarcodeFormat, DecodeHintType },
    ] = await Promise.all([
      import("@zxing/browser"),
      import("@zxing/library"),
    ]);
    if (!mountedRef.current || detectedRef.current) return;

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.ITF,
      BarcodeFormat.QR_CODE,
    ]);
    // TRY_HARDER dramatically improves detection on small, glossy, or slightly off-center 1D barcodes.
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new BrowserMultiFormatReader(hints, {
      delayBetweenScanAttempts: 100,
      delayBetweenScanSuccess: 100,
    });
    const controls = await reader.decodeFromStream(stream, video, (result) => {
      const value = result?.getText();
      if (value) handleSuccessfulDecode(value);
    });

    controlsRef.current = controls;
    if (!mountedRef.current || detectedRef.current) {
      controls.stop();
    }
  };

  const startScanner = async (preferredDeviceId?: string) => {
    stopActiveSession();
    detectedRef.current = false;
    setError(null);
    setStatus("starting");

    if (!window.isSecureContext) {
      setError("secure");
      setStatus("error");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("unsupported");
      setStatus("error");
      return;
    }

    const video = videoRef.current;
    if (!video) {
      setError("unsupported");
      setStatus("error");
      return;
    }

    try {
      const videoConstraints: MediaTrackConstraints = preferredDeviceId
        ? {
            deviceId: { exact: preferredDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          }
        : {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraints,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      await applyTrackCapabilities(stream);

      const currentTrack = stream.getVideoTracks()[0];
      const currentSettings = currentTrack?.getSettings();
      const currentId = currentSettings?.deviceId ?? preferredDeviceId ?? null;
      setActiveDeviceId(currentId);

      // Enumerate rear cameras after permission so multi-lens Android phones can switch lenses.
      if (navigator.mediaDevices.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === "videoinput");
          const backInputs = videoInputs.filter((d) =>
            /back|rear|environment/i.test(d.label),
          );
          setRearDevices(backInputs.length >= 2 ? backInputs : videoInputs.length >= 2 ? videoInputs : []);
        } catch {
          setRearDevices([]);
        }
      }

      // Primary engine: Native hardware-accelerated BarcodeDetector (Google ML Kit on Android Chrome).
      let startedNative = false;
      const DetectorCtor = getNativeBarcodeDetectorCtor();
      if (DetectorCtor) {
        try {
          const supported = DetectorCtor.getSupportedFormats
            ? await DetectorCtor.getSupportedFormats()
            : NATIVE_FORMATS;
          const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
          if (formats.length > 0) {
            const detector = new DetectorCtor({ formats });
            startedNative = true;
            const scanTick = async () => {
              if (!mountedRef.current || detectedRef.current || !streamRef.current) return;
              try {
                if (video.readyState >= 2 && video.videoWidth > 0) {
                  const found = await detector.detect(video);
                  const first = found.find((item) => item.rawValue && item.rawValue.trim().length > 0);
                  if (first?.rawValue) {
                    const shouldStop = handleSuccessfulDecode(first.rawValue);
                    if (shouldStop) return;
                  }
                }
                nativeTimerRef.current = window.setTimeout(() => {
                  void scanTick();
                }, 60);
              } catch {
                // If native detection fails at runtime on a specific device, fall back to ZXing.
                if (mountedRef.current && !detectedRef.current && streamRef.current) {
                  void startZxingFallback(streamRef.current, video);
                }
              }
            };
            nativeTimerRef.current = window.setTimeout(() => {
              void scanTick();
            }, 80);
          }
        } catch {
          startedNative = false;
        }
      }

      // Fallback engine: ZXing with TRY_HARDER enabled (iOS Safari, Firefox, older browsers).
      if (!startedNative) {
        await startZxingFallback(stream, video);
      }

      if (mountedRef.current && !detectedRef.current) {
        setStatus("scanning");
      }
    } catch (startError) {
      stopActiveSession();
      if (mountedRef.current) {
        setError(cameraErrorKey(startError));
        setStatus("error");
      }
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if hardware rejects torch toggle.
    }
  };

  const toggleZoom = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    const nextZoomed = !zoomed;
    const targetZoom = nextZoomed ? Math.min(2, zoomRange.max) : zoomRange.min;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: targetZoom } as MediaTrackConstraintSet],
      });
      setZoomed(nextZoomed);
    } catch {
      // Ignore if hardware rejects zoom change.
    }
  };

  const switchLens = () => {
    if (rearDevices.length < 2) return;
    const currentIndex = rearDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const nextDevice = rearDevices[(currentIndex + 1) % rearDevices.length];
    if (nextDevice) {
      void startScanner(nextDevice.deviceId);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-camera-title"
    >
      <section className="w-full max-w-xl rounded-t-[28px] border border-emerald-100 bg-white p-4 shadow-[0_24px_80px_rgba(15,23,42,0.24)] sm:rounded-[28px] sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-700">
              LakBiz · Grocery
            </p>
            <h2 id="barcode-camera-title" className="mt-0.5 text-base font-bold text-slate-950 sm:text-lg">
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copy.close}
          </button>
        </div>

        <div className="relative h-[62vh] min-h-[300px] max-h-[520px] overflow-hidden rounded-2xl border border-emerald-100 bg-slate-950 sm:h-auto sm:aspect-[16/10]">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            autoPlay
            muted
            playsInline
            aria-label={copy.hint}
          />
          {status !== "scanning" && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-sky-50/95 p-6 text-center"
              aria-live="polite"
            >
              <p
                role={status === "error" ? "alert" : undefined}
                className="max-w-sm text-sm font-medium leading-6 text-slate-700"
              >
                {status === "starting"
                  ? copy.starting
                  : status === "error" && error
                    ? copy[error]
                    : copy.idle}
              </p>
              {status !== "starting" && (
                <button
                  type="button"
                  onClick={() => void startScanner()}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-200"
                >
                  {status === "error" ? copy.retry : copy.start}
                </button>
              )}
            </div>
          )}
          {status === "scanning" && (
            <>
              <div className="pointer-events-none absolute inset-x-[5%] inset-y-[14%] rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_999px_rgba(15,23,42,0.14)]">
                <div className="absolute inset-x-4 top-1/2 h-[1.5px] -translate-y-1/2 bg-emerald-400/70 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
              </div>
              {lastScannedBanner && (
                <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-lg">
                  ✓ {copy.scannedBadge}: {lastScannedBanner}
                </div>
              )}
              {(torchSupported || zoomRange || rearDevices.length >= 2 || allowContinuous) && (
                <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-center gap-2">
                  {allowContinuous && (
                    <button
                      type="button"
                      onClick={() => setContinuousMode((prev) => !prev)}
                      aria-pressed={continuousMode}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold shadow-md backdrop-blur-md transition ${
                        continuousMode
                          ? "bg-emerald-500 text-white"
                          : "bg-slate-950/70 text-white hover:bg-slate-950/85"
                      }`}
                    >
                      {continuousMode ? copy.keepScanningOn : copy.keepScanningOff}
                    </button>
                  )}
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={() => void toggleTorch()}
                      aria-pressed={torchOn}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold shadow-md backdrop-blur-md transition ${
                        torchOn
                          ? "bg-amber-400 text-slate-950"
                          : "bg-slate-950/70 text-white hover:bg-slate-950/85"
                      }`}
                    >
                      {torchOn ? copy.flashOn : copy.flashOff}
                    </button>
                  )}
                  {zoomRange && (
                    <button
                      type="button"
                      onClick={() => void toggleZoom()}
                      aria-pressed={zoomed}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold shadow-md backdrop-blur-md transition ${
                        zoomed
                          ? "bg-emerald-500 text-white"
                          : "bg-slate-950/70 text-white hover:bg-slate-950/85"
                      }`}
                    >
                      {zoomed ? copy.zoom1x : copy.zoom2x}
                    </button>
                  )}
                  {rearDevices.length >= 2 && (
                    <button
                      type="button"
                      onClick={switchLens}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-slate-950/70 px-3.5 text-xs font-bold text-white shadow-md backdrop-blur-md transition hover:bg-slate-950/85"
                    >
                      {copy.switchLens}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <p className="mt-3 text-sm leading-6 text-slate-600">{copy.hint}</p>
      </section>
    </div>
  );
}
