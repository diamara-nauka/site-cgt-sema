// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

// Déploiement sur Cloudflare Workers via l'adaptateur officiel.
// Les pages sont prérendues (HTML statique) ; seules les routes marquées
// `export const prerender = false` (ex. /api/contact) s'exécutent dans le Worker.
export default defineConfig({
  output: "static",
  adapter: cloudflare({
    // Images statiques (logos SVG / favicons) dans public/ : pas de traitement, pas de binding Cloudflare Images
    imageService: "passthrough",
  }),
  // Pas de sessions : évite la création automatique d'un KV « SESSION »
  session: false,
  // La compression HTML d'Astro supprime les retours à la ligne entre un mot
  // et une balise (« regroupe\n<strong>les… » → « regroupe<strong>les… ») :
  // des mots se retrouvent collés. On garde les espaces tels quels.
  compressHTML: false,
  build: {
    // /contact/ → contact/index.html
    format: "directory",
  },
});
