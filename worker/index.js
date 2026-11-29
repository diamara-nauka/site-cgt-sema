/**
 * Point d'entrée du Worker Cloudflare.
 *
 * - /api/contact : formulaire de contact (envoi par email via Resend)
 * - tout le reste : fichiers statiques générés par Eleventy (_site)
 */
import { handleContactPost, handleContactOptions } from "./contact.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/contact") {
      if (request.method === "POST") return handleContactPost(request, env);
      if (request.method === "OPTIONS") return handleContactOptions();
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "POST, OPTIONS" },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
