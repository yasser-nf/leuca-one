"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";

export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);

  useEffect(() => {
    const handle = setTimeout(() => {
      const next = q.trim();
      if (next === initial) return;
      router.replace(next ? `/search?q=${encodeURIComponent(next)}` : "/search");
    }, 300);
    return () => clearTimeout(handle);
  }, [q, initial, router]);

  return (
    <Input
      value={q}
      onChange={(e) => setQ(e.target.value)}
      placeholder="Nom, SKU ou 0012"
      autoFocus
    />
  );
}
