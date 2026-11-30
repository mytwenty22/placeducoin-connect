// /sitemap.xml dynamique : pages publiques + une URL par commerce publié, générée à chaque requête
// (mise en cache 1 h par le CDN Vercel). Chaque commerce n'apparaît qu'une fois, sous son URL
// canonique : le Site Pro s'il est actif, la fiche gratuite sinon (src/lib/seo.ts).
import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";
import { commerceCanonicalPath } from "@/lib/seo";
import { getSiteUrl } from "@/lib/site-url";

const STATIC_PATHS = ["/", "/pro", "/mairie", "/legal", "/cgv"];
const PAGE_SIZE = 1000;

type SitemapEntry = { loc: string; changefreq: string; priority: string };

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function loadPublishedCommerces() {
  const rows: { slug: string; site_actif: boolean }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    // La RLS cache déjà au public les fiches suspendues ou masquées ; les filtres explicites
    // gardent le sitemap correct même si cette route lisait un jour avec une clé de service.
    const { data, error } = await supabase
      .from("commerces")
      .select("slug, site_actif")
      .eq("is_demo", false)
      .is("suspended_at", null)
      .is("masquee_at", null)
      .not("slug", "is", null)
      .order("slug", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const base = getSiteUrl();
        let commerces: { slug: string; site_actif: boolean }[];
        try {
          commerces = await loadPublishedCommerces();
        } catch (error) {
          console.error("sitemap.xml: lecture des commerces impossible", error);
          return new Response("Sitemap temporairement indisponible", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "300" },
          });
        }

        const entries: SitemapEntry[] = [
          ...STATIC_PATHS.map((path) => ({
            loc: `${base}${path === "/" ? "/" : path}`,
            changefreq: path === "/" ? "daily" : "monthly",
            priority: path === "/" ? "1.0" : "0.5",
          })),
          ...commerces.map((c) => ({
            loc: `${base}${commerceCanonicalPath(encodeURIComponent(c.slug), c.site_actif)}`,
            changefreq: "daily",
            priority: c.site_actif ? "0.9" : "0.7",
          })),
        ];

        const body =
          `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          entries
            .map(
              (e) =>
                `  <url><loc>${escapeXml(e.loc)}</loc><changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`,
            )
            .join("\n") +
          `\n</urlset>\n`;

        return new Response(body, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
          },
        });
      },
    },
  },
});
