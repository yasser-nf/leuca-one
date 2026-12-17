import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { SearchBox } from "@/components/search/search-box";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import type { Product, Variant } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: { q?: string };
}) {
  const q = (searchParams.q ?? "").trim().slice(0, 80);
  const supabase = createClient();
  let products: Product[] = [];
  let variants: Variant[] = [];
  let fallback = false;

  if (q) {
    const { data: ids, error } = await supabase.rpc("search_product_ids", { p_query: q });
    if (error || isSchemaMissing(error)) {
      fallback = true;
      const safe = q.replace(/[%_,().]/g, " ").trim();
      const { data } = await supabase
        .from("products")
        .select("*")
        .or(`name.ilike.%${safe}%,sku.ilike.%${safe}%`)
        .limit(40);
      products = (data ?? []) as Product[];
    } else {
      const idList = (ids ?? []) as string[];
      if (idList.length > 0) {
        const [{ data: productRows }, { data: variantRows }] = await Promise.all([
          supabase.from("products").select("*").in("id", idList.slice(0, 40)),
          supabase.from("variants").select("*").in("model_id", idList.slice(0, 40)).order("sku"),
        ]);
        products = (productRows ?? []) as Product[];
        variants = (variantRows ?? []) as Variant[];
      }
    }
  }

  const needle = q.toLowerCase();

  return (
    <div>
      <PageHeader
        title="Recherche"
        subtitle="Nom, SKU ou code (0012 montre toutes les couleurs)"
        backHref="/"
      />
      <SearchBox initial={q} />
      {!q ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Tapez un nom, un SKU <span className="font-mono">LDZ-S-0012-BK</span> ou un code modèle.
        </p>
      ) : products.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Aucun résultat.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {products.map((product) => {
            const colours = variants.filter((variant) => variant.model_id === product.id);
            return (
              <li key={product.id} className="rounded-xl border border-border/80 bg-card p-3">
                <Link href={`/products/${product.id}`} className="block">
                  <p className="text-sm font-medium">{product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {product.sku}
                    {product.internal_code ? ` · ${product.internal_code}` : ""}
                    {product.type ? ` · ${product.type}` : ""}
                  </p>
                </Link>
                {colours.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {colours.map((variant) => {
                      const hit =
                        variant.sku.toLowerCase().includes(needle) ||
                        variant.color_name.toLowerCase().includes(needle) ||
                        variant.color_code.toLowerCase().includes(needle);
                      return (
                        <li key={variant.id}>
                          <Link
                            href={`/variants/${variant.id}`}
                            className="flex items-center justify-between gap-2 rounded-md px-1 py-1 text-sm hover:bg-muted"
                          >
                            <span>
                              {variant.color_name}{" "}
                              <span className="font-mono text-xs text-muted-foreground">{variant.sku}</span>
                            </span>
                            {hit ? <Badge variant="secondary">code</Badge> : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : fallback ? null : (
                  <p className="mt-2 text-xs text-muted-foreground">Pas encore de variante.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
