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
 *   - RESEND_API_KEY : Clé API Resend (https://resend.com)
 *   - CONTACT_EMAIL  : Adresse email de destination (ex: contact@cgt-sema.fr)
 *   - FROM_EMAIL     : Adresse email d'envoi vérifiée dans Resend (ex: noreply@cgt-sema.fr)
 * En local : fichier .dev.vars (non versionné), lu par `astro dev`.
 */

import { env } from "cloudflare:workers";

// Exécutée dans le Worker, pas prérendue au build
export const prerender = false;

export async function POST({ request }) {
  // CORS headers
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  try {
    const body = await request.json();
    const { name, email, phone, message, objet } = body;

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
export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

// Toute autre méthode (GET, PUT…) : 405
export function ALL() {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "POST, OPTIONS" },
  });
}
