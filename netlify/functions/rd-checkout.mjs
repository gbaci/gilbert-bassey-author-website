// Starts an Ali: Raindance payment. The checkout page (/raindance/checkout) posts the buyer's
// details here as JSON; we work out the price ourselves, start a Paystack transaction with the
// order in its metadata, and answer with the URL of Paystack's payment page.

import { PRODUCTS, TEE_SIZES, STATES, available, cleanExtras, deliveryFee, hasExtras, orderTotal, initializeTransaction, recordCheckoutStart } from "../lib/raindance-shop.mjs";

const reply = (status, body) => ({ statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const clean = (v, max = 300) => String(v || "").trim().slice(0, max);

// Bring the buyer back to the address they're on, so a preview returns to that preview.
// Anything but our domain or a Netlify address falls back to the live site.
function returnSite(event) {
  try {
    const url = new URL(event.rawUrl);
    if (url.protocol === "https:" && /(^|\.)gilbertbassey\.com$|\.netlify\.app$/.test(url.hostname)) return url.origin;
  } catch { /* no usable address on the request */ }
  return "https://gilbertbassey.com";
}

function cookie(event, name) {
  const m = String(event.headers?.cookie || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

export const handler = async (event) => {
  // The checkout page asks this to know whether to show its test-mode banner.
  if (event.httpMethod === "GET") return reply(200, { testMode: (process.env.PAYSTACK_SECRET_KEY || "").startsWith("sk_test_") });
  if (event.httpMethod !== "POST") return reply(405, { error: "Use POST" });

  let f;
  try { f = JSON.parse(event.body || "{}"); } catch { return reply(400, { error: "Bad request" }); }
  if (f.leave_blank) return reply(400, { error: "Bad request" });  // honeypot: only bots fill it

  const item = clean(f.item, 20);
  const product = PRODUCTS[item];
  if (!product || !available(item)) return reply(400, { error: "This edition isn't available." });

  const email = clean(f.email, 200).toLowerCase();
  const extras = cleanExtras(item, f);
  const needsDelivery = product.physical || hasExtras(extras);
  const needsPhone = needsDelivery || !product.noPhone;
  const meta = {
    item,
    qty: Math.max(1, Math.min(parseInt(f.qty, 10) || 1, product.maxQty)),
    name: clean(f.name, 120),
    email,
    phone: needsPhone ? clean(f.phone, 40) : "",
    address: needsDelivery ? clean(f.address, 500) : "",
    city: needsDelivery ? clean(f.city, 80) : "",
    state: needsDelivery ? clean(f.state, 80) : "",
    tee_size: product.teeSize ? clean(f.tee_size, 5) : "",
    tees: extras.tees.map(([size, n]) => `${size}:${n}`).join(","),
    posters: extras.posters.join(","),
    cards: extras.cards ? "1" : "",
    adm: extras.adm ? "1" : "",  // A Decent Man add-on, signed products only
    delivery: "",  // filled in below once the state is checked
    src: clean(f.src, 40).replace(/[^\w.-]/g, ""),  // which ad brought the order, e.g. ig, fb, wa
    // For Meta's Conversions API (sent only once Paystack confirms payment): the buyer's Meta browser
    // cookies, address, and browser, so Meta can match the sale to the ad they clicked.
    fbp: clean(cookie(event, "_fbp"), 100),
    fbc: clean(cookie(event, "_fbc"), 300),
    ip: clean(event.headers?.["x-nf-client-connection-ip"] || event.headers?.["client-ip"] || "", 60),
    ua: clean(event.headers?.["user-agent"], 300),
  };
  if (item === "patron") {
    const self = f.distribution === "Patron distributes";
    Object.assign(meta, {
      distribution: self ? "Patron distributes" : "Giveaway by Gilbert",
      patron_address: self ? clean(f.patron_address, 500) : "",
      social_handle: self ? "" : clean(f.social_handle, 120),
    });
  }

  const missing = [];
  if (meta.name.length < 2) missing.push("your name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push("a valid email");
  if (needsPhone && meta.phone.length < 7) missing.push("your phone number");
  if (needsDelivery && (meta.address.length < 5 || !meta.city)) missing.push("your delivery address");
  if (needsDelivery && !STATES.includes(meta.state)) missing.push("your state");
  if (meta.distribution === "Patron distributes" && meta.patron_address.length < 5) missing.push("the address for your copies");
  if (product.teeSize && !TEE_SIZES.includes(meta.tee_size)) missing.push("a T-shirt size");
  if (missing.length) return reply(400, { error: "Please add " + missing.join(", ") + "." });

  if (needsDelivery) meta.delivery = String(deliveryFee(meta.state, item, extras));
  meta.price = String(product.price);
  const site = returnSite(event);
  const amount = orderTotal(item, meta.qty, extras, needsDelivery ? deliveryFee(meta.state, item, extras) : 0);
  const started = await initializeTransaction({
    email,
    amountNaira: amount,
    callbackUrl: `${site}/.netlify/functions/rd-paystack-return`,
    metadata: meta,
  });
  if (!started) return reply(502, { error: "We couldn't start the payment. Please try again in a minute." });
  await recordCheckoutStart(meta, started.reference, amount);
  return reply(200, { url: started.url });
};
