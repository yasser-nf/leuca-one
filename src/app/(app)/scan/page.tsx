"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BarcodeScanner } from "@/components/scan/barcode-scanner";
import { createClient } from "@/lib/supabase/client";
import { errorText } from "@/lib/schema-errors";

export default function ScanPage() {
  const router = useRouter();
  const [camera, setCamera] = useState(true);
  const [cameraError, setCameraError] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function openCode(raw: string) {
    const value = raw.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("find_variant_by_code", { p_code: value });
      if (error) throw error;
      if (!data) {
        toast.error("Aucune variante pour ce code.");
        setBusy(false);
        return;
      }
      setCamera(false);
      router.push(`/variants/${data}`);
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void openCode(code);
  }

  return (
    <div>
      <PageHeader title="Scanner" subtitle="Code 128 ou QR du SKU" backHref="/stock" />
      {cameraError ? <p className="mb-2 text-sm text-destructive">{cameraError}</p> : null}
      <BarcodeScanner active={camera} onDetect={(value) => void openCode(value)} onError={setCameraError} />
      <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => setCamera((v) => !v)}>
        {camera ? "Fermer la caméra" : "Ouvrir la caméra"}
      </Button>
      <form onSubmit={onSubmit} className="mt-4 flex gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="LDZ-S-0012-BK"
          className="font-mono"
          autoCapitalize="characters"
        />
        <Button type="submit" disabled={busy}>
          Ouvrir
        </Button>
      </form>
    </div>
  );
}
