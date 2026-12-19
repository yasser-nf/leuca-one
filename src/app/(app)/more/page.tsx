"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ClipboardList,
  FileUp,
  LogOut,
  Printer,
  ScanLine,
  Search,
  Settings,
  Ship,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { createClient } from "@/lib/supabase/client";

const links = [
  { href: "/shipments", label: "Expéditions & coût de revient", icon: Ship },
  { href: "/search", label: "Recherche nom, SKU ou code", icon: Search },
  { href: "/scan", label: "Scanner un code-barres", icon: ScanLine },
  { href: "/labels", label: "Imprimer des étiquettes", icon: Printer },
  { href: "/stock/inventaire", label: "Inventaire", icon: ClipboardList },
  {
    href: "/settings",
    label: "Paramètres & taux CNY→DZD",
    icon: Settings,
  },
  {
    href: "/import",
    label: "Import CSV modèles",
    icon: FileUp,
  },
];

export default function MorePage() {
  const router = useRouter();

  async function logout() {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.replace("/login");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erreur déconnexion");
    }
  }

  return (
    <div>
      <PageHeader title="Plus" subtitle="Variantes, SKU et stock par lieu" />
      <ul className="space-y-2">
        {links.map((l) => {
          const Icon = l.icon;
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                className="flex items-center gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 text-sm font-medium transition hover:border-accent/40"
              >
                <Icon className="h-5 w-5 text-accent" />
                {l.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 text-sm font-medium text-destructive"
          >
            <LogOut className="h-5 w-5" />
            Se déconnecter
          </button>
        </li>
      </ul>
      <p className="mt-8 text-center text-xs text-muted-foreground">
        Phase 2 (partiel) — expéditions et coût de revient. Calculateur de prix ensuite.
      </p>
    </div>
  );
}
