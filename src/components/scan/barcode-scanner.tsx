"use client";

import { useEffect, useId, useRef } from "react";

export function BarcodeScanner({
  active,
  onDetect,
  onError,
}: {
  active: boolean;
  onDetect: (code: string) => void;
  onError?: (message: string) => void;
}) {
  const reactId = useId().replace(/:/g, "");
  const regionId = `barcode-reader-${reactId}`;
  const onDetectRef = useRef(onDetect);
  const onErrorRef = useRef(onError);
  const lastRef = useRef({ code: "", at: 0 });

  useEffect(() => {
    onDetectRef.current = onDetect;
    onErrorRef.current = onError;
  }, [onDetect, onError]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let scanner: { stop: () => Promise<void>; clear: () => void } | null = null;

    (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
        if (stopped) return;
        const instance = new Html5Qrcode(regionId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
          ],
          verbose: false,
        });
        scanner = instance;
        await instance.start(
          { facingMode: "environment" },
          { fps: 8, qrbox: { width: 260, height: 130 } },
          (text) => {
            const code = text.trim();
            if (!code) return;
            const now = Date.now();
            if (code === lastRef.current.code && now - lastRef.current.at < 800) return;
            lastRef.current = { code, at: now };
            onDetectRef.current(code);
          },
          () => {}
        );
      } catch (err) {
        if (stopped) return;
        const message = err instanceof Error ? err.message : "Caméra indisponible";
        onErrorRef.current?.(
          message.includes("Permission") || message.includes("NotAllowed")
            ? "Autorisez la caméra, ou saisissez le code."
            : "Caméra indisponible. Saisissez le code."
        );
      }
    })();

    return () => {
      stopped = true;
      const current = scanner;
      if (!current) return;
      current.stop().then(() => current.clear()).catch(() => {});
    };
  }, [active, regionId]);

  if (!active) return null;

  return (
    <div className="overflow-hidden rounded-xl border border-border/80 bg-black">
      <div id={regionId} className="min-h-48 w-full" />
    </div>
  );
}
