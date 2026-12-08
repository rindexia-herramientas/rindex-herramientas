// Rindex · intermediario de pagos con Mercado Pago (Cloudflare Worker)
// Guarda la clave de Mercado Pago fuera de la página y confirma si un pago está aprobado.
// Configuración en Cloudflare (Settings > Variables and Secrets):
//   MP_ACCESS_TOKEN  -> tipo "Secret": tu Access Token de Mercado Pago (APP_USR-...)
//   PRECIO           -> tipo "Text": precio del PDF en pesos, por ejemplo 1500

const ORIGEN = "https://herramientas.rindexia.com";
const VUELTA = ORIGEN + "/empleada-domestica/";

function cors(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": ORIGEN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return cors({});
    const precio = Number(env.PRECIO || 0);
    const mp = (path, init = {}) =>
      fetch("https://api.mercadopago.com" + path, {
        ...init,
        headers: { Authorization: "Bearer " + env.MP_ACCESS_TOKEN, "Content-Type": "application/json", ...(init.headers || {}) },
      });

    // Precio vigente (lo muestra la ventanita de la calculadora)
    if (url.pathname === "/precio") return cors({ precio });

    // Crea el pago y devuelve el link de Mercado Pago
    if (url.pathname === "/crear" && request.method === "POST") {
      if (!precio || !env.MP_ACCESS_TOKEN) return cors({ error: "Falta configurar PRECIO o MP_ACCESS_TOKEN" }, 500);
      const ref = "rindex-pdf-" + crypto.randomUUID();
      const r = await mp("/checkout/preferences", {
        method: "POST",
        body: JSON.stringify({
          items: [{ id: "pdf-domestica", title: "PDF liquidación empleada casa particular - Rindex", quantity: 1, unit_price: precio, currency_id: "ARS" }],
          external_reference: ref,
          back_urls: { success: VUELTA + "?pago=ok", failure: VUELTA + "?pago=error", pending: VUELTA + "?pago=pendiente" },
          auto_return: "approved",
          statement_descriptor: "RINDEX",
        }),
      });
      const d = await r.json();
      if (!r.ok) return cors({ error: "Mercado Pago rechazó la creación del pago", detalle: d.message || "" }, 502);
      return cors({ link: d.init_point, ref });
    }

    // Confirma que el pago esté aprobado, sea por el monto correcto y sea de este producto
    if (url.pathname === "/verificar") {
      const id = (url.searchParams.get("payment_id") || "").replace(/\D/g, "");
      if (!id) return cors({ aprobado: false, motivo: "sin_id" });
      const r = await mp("/v1/payments/" + id);
      if (!r.ok) return cors({ aprobado: false, motivo: "no_encontrado" });
      const p = await r.json();
      const aprobado =
        p.status === "approved" &&
        Number(p.transaction_amount) >= precio &&
        String(p.external_reference || "").startsWith("rindex-pdf-");
      return cors({ aprobado, estado: p.status });
    }

    return cors({ error: "No encontrado" }, 404);
  },
};
