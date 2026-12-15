/**
 * Formulaire de contact — POST /api/contact
 *
 * Route Astro rendue à la demande dans le Worker Cloudflare
 * (adaptateur @astrojs/cloudflare), le reste du site étant prérendu.
 *
 * Reçoit les messages du formulaire de contact et les envoie
 * par email via l'API Resend.
 *
 * Variables d'environnement requises (tableau de bord Cloudflare :
 * Workers & Pages → site-cgt-sema → Settings → Variables and Secrets) :
 *   - RESEND_API_KEY       : Clé API Resend (https://resend.com)
 *   - TURNSTILE_SECRET_KEY : Clé secrète Cloudflare Turnstile
 *   - CONTACT_EMAIL        : Adresse email de destination (ex: contact@cgt-sema.fr)
 *   - FROM_EMAIL           : Adresse email d'envoi vérifiée dans Resend (ex: noreply@cgt-sema.fr)
 * En local : fichier .dev.vars (non versionné), lu par `astro dev`.
 */

import { env } from "cloudflare:workers";

// Exécutée dans le Worker, pas prérendue au build
export const prerender = false;

const ALLOWED_ORIGINS = new Set([
  "https://cgt-sema.fr",
  "https://www.cgt-sema.fr",
]);

const ALLOWED_HOSTNAMES = new Set(["cgt-sema.fr", "www.cgt-sema.fr"]);
const EXPECTED_ACTION = "contact";
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) || origin.startsWith("http://localhost:"))
  ) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

export async function POST({ request }) {
  const headers = getCorsHeaders(request);

  try {
    const body = await request.json();
    const { name, email, phone, message, objet, website, turnstileToken } =
      body;

    // 1. Honeypot anti-spam : si rempli par un bot, on répond 200 sans rien envoyer
    if (website && String(website).trim().length > 0) {
      return new Response(
        JSON.stringify({ success: true, message: "Message envoyé avec succès." }),
        { status: 200, headers },
      );
    }

    // 2. Vérification Cloudflare Turnstile côté serveur
    if (!env.TURNSTILE_SECRET_KEY) {
      console.error("TURNSTILE_SECRET_KEY non configurée dans le Worker.");
      return new Response(
        JSON.stringify({
          error: "Service temporairement indisponible. Veuillez réessayer plus tard.",
        }),
        { status: 500, headers },
      );
    }

    if (
      !turnstileToken ||
      typeof turnstileToken !== "string" ||
      turnstileToken.trim().length === 0 ||
      turnstileToken.length > MAX_TURNSTILE_TOKEN_LENGTH
    ) {
      return new Response(
        JSON.stringify({
          error: "Vérification anti-spam manquante. Veuillez réessayer.",
        }),
        { status: 400, headers },
      );
    }

    const verifyBody = new URLSearchParams({
      secret: env.TURNSTILE_SECRET_KEY,
      response: turnstileToken,
    });
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) {
      verifyBody.set("remoteip", clientIp);
    }

    const turnstileRes = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: verifyBody,
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!turnstileRes.ok) {
      console.error("Turnstile siteverify HTTP error:", turnstileRes.status);
      return new Response(
        JSON.stringify({
          error:
            "Impossible de valider la vérification anti-spam. Veuillez réessayer.",
        }),
        { status: 502, headers },
      );
    }

    const turnstileOutcome = await turnstileRes.json();
    const isLocalhost = new URL(request.url).hostname === "localhost";

    if (!turnstileOutcome.success) {
      console.warn(
        "Turnstile rejected:",
        JSON.stringify(turnstileOutcome["error-codes"] || []),
      );
      return new Response(
        JSON.stringify({
          error: "La vérification anti-spam a échoué. Veuillez réessayer.",
        }),
        { status: 403, headers },
      );
    }

    if (
      turnstileOutcome.action !== EXPECTED_ACTION ||
      (!isLocalhost && !ALLOWED_HOSTNAMES.has(turnstileOutcome.hostname))
    ) {
      console.warn(
        "Turnstile metadata mismatch:",
        JSON.stringify({
          action: turnstileOutcome.action,
          hostname: turnstileOutcome.hostname,
        }),
      );
      return new Response(
        JSON.stringify({
          error: "La vérification anti-spam a échoué. Veuillez réessayer.",
        }),
        { status: 403, headers },
      );
    }

    const escapeHtml = (value) =>
      String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    // Objet de la demande : liste fermée, sinon « Autre demande »
    const OBJETS = {
      adhesion: "Adhésion",
      droits: "Question sur mes droits",
      autre: "Autre demande",
    };
    const objetLabel = OBJETS[objet] || OBJETS.autre;

    // Validation
    if (!message || message.trim().length === 0) {
      return new Response(JSON.stringify({ error: "Le message est requis." }), {
        status: 400,
        headers,
      });
    }

    if (message.trim().length > 5000) {
      return new Response(
        JSON.stringify({
          error: "Le message est trop long (max 5000 caractères).",
        }),
        { status: 400, headers },
      );
    }

    // Build email content
    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #D11313; padding: 24px 32px; border-radius: 8px 8px 0 0;">
          <h1 style="color: #fff; margin: 0; font-size: 20px;">Nouveau message — CGT SEMA</h1>
        </div>
        <div style="background: #1a1a1a; padding: 32px; border-radius: 0 0 8px 8px; color: #e0e0e0;">
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
            <tr>
              <td style="padding: 8px 0; color: #888; width: 96px;">Objet</td>
              <td style="padding: 8px 0; color: #f0f0f0;">${objetLabel}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #888; width: 96px;">Nom</td>
              <td style="padding: 8px 0; color: #f0f0f0;">${name ? escapeHtml(name) : "Non renseigné"}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #888;">Email</td>
              <td style="padding: 8px 0; color: #f0f0f0;">${email ? escapeHtml(email) : "Non renseigné"}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #888;">Téléphone</td>
              <td style="padding: 8px 0; color: #f0f0f0;">${phone ? escapeHtml(phone) : "Non renseigné"}</td>
            </tr>
          </table>
          <div style="background: #252525; border-left: 3px solid #D11313; padding: 20px; border-radius: 4px;">
            <p style="margin: 0; white-space: pre-wrap; line-height: 1.7; color: #e0e0e0;">${escapeHtml(message)}</p>
          </div>
          <p style="margin-top: 24px; font-size: 12px; color: #666;">
            Ce message a été envoyé depuis le formulaire de contact du site CGT SEMA.
          </p>
        </div>
      </div>
    `;

    // Send via Resend
    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.FROM_EMAIL || "CGT SEMA <noreply@cgt-sema.fr>",
        to: [env.CONTACT_EMAIL || "contact@cgt-sema.fr"],
        subject: `[CGT SEMA] ${objetLabel}${name ? ` — ${name}` : ""}`,
        html: emailHtml,
        reply_to: email || undefined,
      }),
    });

    if (!resendResponse.ok) {
      const errorData = await resendResponse.json();
      console.error("Resend error:", JSON.stringify(errorData));
      return new Response(
        JSON.stringify({
          error: "Erreur lors de l'envoi du message. Veuillez réessayer.",
        }),
        { status: 500, headers },
      );
    }

    return new Response(
      JSON.stringify({ success: true, message: "Message envoyé avec succès." }),
      { status: 200, headers },
    );
  } catch (err) {
    console.error("Contact function error:", err);
    return new Response(
      JSON.stringify({ error: "Une erreur inattendue est survenue." }),
      { status: 500, headers },
    );
  }
}

// Handle CORS preflight
export function OPTIONS({ request }) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

// Toute autre méthode (GET, PUT…) : 405
export function ALL() {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "POST, OPTIONS" },
  });
}
