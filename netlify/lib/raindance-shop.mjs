// Ali: Raindance shop: the price list and the Paystack + recording logic shared by the
// three checkout functions (rd-checkout, rd-paystack-return, rd-paystack-webhook).
//
// Pattern from the Calabar Pot site: the Paystack secret key stays on the server, prices come
// from this file (never from the browser), every payment is verified with Paystack, the amount
// is checked against our price, and recording an order twice is harmless (the Deliveries sheet
// ignores a reference it already has; MailerLite only greets someone once per group).
//
// Netlify → Site configuration → Environment variables (never in this file):
//   PAYSTACK_SECRET_KEY   test key (sk_test_…) while testing, live key (sk_live_…) at launch
//   DELIVERIES_HOOK_URL   the Raindance Deliveries script (already set)
//   MAILERLITE_API_KEY    a MailerLite token for the site
//   META_CAPI_TOKEN       Meta Conversions API token for pixel 1912184123065613 (Events Manager → Settings)
//   ADM_EBOOK_PDF, ADM_EBOOK_EPUB   private links to the A Decent Man ebook files (see adm-ebook.mjs).
//                         Until both are set, that ebook can't be bought.
//   META_TEST_CODE        optional: Meta "Test events" code while checking; remove it afterwards
// See wip/RAINDANCE-PAYSTACK-PLAN.md.

import { createHash } from "node:crypto";

const PAYSTACK_API = "https://api.paystack.co";
const ML_API = "https://connect.mailerlite.com/api";

const ML_BUYERS = "200694714855327093";   // ali: raindance buyers (buyer thank-you, review emails)
const ML_PATRONS = "202839595744757187";  // ali: raindance founding patrons (patron thank-you + form)
const ML_EBOOK = "202850623440290905";    // ali: raindance ebook buyers (download email from 1 January)
// Signed-copy checkouts that reached Paystack. Removed again on payment, so anyone still in it an hour
// later hasn't paid: the MailerLite automation "raindance unfinished order" emails them once.
const ML_ADM_PAPERBACK = "208029671962445306"; // adm: paperback buyers
const ML_ADM_EBOOK = "208029672659748686";     // adm: ebook buyers (download email)
const ML_CHECKOUT = "207820957426910242"; // raindance checkout started (unpaid)

// Prices in naira. `physical` products need a Nigerian delivery address; `maxQty` 1 means no quantity box.
export const PRODUCTS = {
  ebook: { name: "Ali: Raindance (Ebook)", price: 5000, physical: false, noPhone: true, extras: true, maxQty: 1, group: ML_BUYERS, extraGroup: ML_EBOOK },
  paperback: { name: "Ali: Raindance (Paperback)", price: 10000, physical: true, extras: true, maxQty: 10, group: ML_BUYERS },
  hardcover: { name: "Ali: Raindance (Hardcover)", price: 25000, physical: true, extras: true, maxQty: 10, group: ML_BUYERS },
  bundle: { name: "The ATOGAM Collector’s Box", price: 50000, physical: true, maxQty: 1, group: ML_BUYERS },
  patron: { name: "Founding Patron (A Tale of Gods and Men)", price: 250000, physical: false, maxQty: 1, group: ML_PATRONS },
  // Hidden: only linked from the launch-team welcome email. Reopened 1 Jan 2027; closes for good Fri 8 Jan, 11:59 pm Lagos. The date is here AND in checkout.html.
  launch: { name: "Ali: Raindance (Signed Paperback, Launch Team, add 1 collectible per copy)", price: 6500, physical: true, extras: true, teePrice: 20000, posterPrice: 3000, maxQty: 10,
    group: ML_BUYERS, until: "2027-01-09T00:00:00+01:00" },
  // Hidden: general-list ₦6,500 price test, only linked from that email (22 Dec 2026).
  // Ends as the email says: Thursday 24 December, 11:59 pm Lagos time. To extend, move `until` here AND in checkout.html.
  offer: { name: "Ali: Raindance (Signed Paperback, General List ₦6,500 Offer)", price: 6500, physical: true, extras: true, maxQty: 10,
    group: ML_BUYERS, until: "2026-12-25T00:00:00+01:00" },
  // Hidden: the signed-paperback Meta ads (25 Dec 2026), via /raindance/order. No extras, one-screen checkout.
  // Signed copies continue after launch (Gilbert, 29 Dec 2026); the checkout has no end date.
  // To close it, add until: "<date>" here AND in checkout.html.
  // From 26 Dec 2026: ₦13,500 per copy, delivery included anywhere in Nigeria (was ₦10,000 + delivery).
  // `oldPrice` lets an order started at the old price, and paid after the change, still be recorded.
  // From 27 Dec 2026: a tick box at checkout adds one signed A Decent Man for ₦7,500 (₦12,000 in bookstores), same parcel.
  signed: { name: "Ali: Raindance (Signed Paperback, Sales Ad)", price: 13500, oldPrice: 10000, freeDelivery: true, physical: true, maxQty: 10,
    admAddon: 7500, group: ML_BUYERS },
  // A Decent Man, sold from /a-decent-man (27 Dec 2026). `book: "adm"` keeps these orders out of the Raindance
  // lists and tells Meta which book was sold. Keep in step with checkout.html and a-decent-man.html.
  adm: { name: "A Decent Man (Signed Paperback)", book: "adm", price: 13500, freeDelivery: true, physical: true, maxQty: 10, group: ML_ADM_PAPERBACK },
  adm_ebook: { name: "A Decent Man (Ebook)", book: "adm", price: 5000, physical: false, noPhone: true, maxQty: 1, group: ML_ADM_EBOOK, needs: ["ADM_EBOOK_PDF", "ADM_EBOOK_EPUB"] },
};

export const TEE_SIZES = ["S", "M", "L", "XL", "XXL"];

// Extras from the order page. Only products marked `extras` can have them, and they all need delivery.
export const TEE_PRICE = 25000;
export const MAX_TEES = 10;
export const POSTER_PRICE = 5000;
export const CARDS_PRICE = 5000;
export const POSTERS = {
  rainmaker: "The Rainmaker",
  ali: "Ali",
  cover: "Ali and the Rainmaker",
  podium: "The Rainmaker at the podium",
};

/** Tees as "M:2,L:1" turned into [["M", 2], ["L", 1]]: real sizes only, whole numbers, and no more than MAX_TEES in all. */
function cleanTees(raw) {
  const asked = {};
  String(raw || "").split(",").forEach((part) => {
    const [size, n] = part.split(":");
    asked[size] = parseInt(n, 10);
  });
  let left = MAX_TEES;
  const tees = [];
  TEE_SIZES.forEach((size) => {
    const n = Math.min(asked[size] || 0, left);
    if (n > 0) { tees.push([size, n]); left -= n; }
  });
  return tees;
}

const teeCount = (x) => x.tees.reduce((sum, [, n]) => sum + n, 0);

/** Tees written out for a person: "L" for one, "M x2, L x1" for more. */
export function teeSummary(x) {
  if (teeCount(x) === 1) return x.tees[0][0];
  return x.tees.map(([size, n]) => `${size} x${n}`).join(", ");
}

/** The extras in an order, cleaned: only real tees and posters, posters once each, and only on products that allow them. */
export function cleanExtras(item, f) {
  // A Decent Man add-on (one signed copy): only on products with an `admAddon` price. It ships in the
  // same parcel, so it doesn't count as an extra for delivery (see hasExtras).
  const adm = !!PRODUCTS[item]?.admAddon && (f.adm === true || f.adm === "1");
  if (!PRODUCTS[item]?.extras) return { tees: [], posters: [], cards: false, adm };
  const asked = Array.isArray(f.posters) ? f.posters : String(f.posters || "").split(",");
  return {
    tees: cleanTees(f.tees),
    posters: Object.keys(POSTERS).filter((id) => asked.includes(id)),
    cards: f.cards === true || f.cards === "1",
    adm,
  };
}

export const hasExtras = (x) => x.tees.length > 0 || x.posters.length > 0 || x.cards;

// Delivery, paid with the order (decided 25 Dec 2026): one fee per order, whatever is in it.
// Lagos costs us about ₦3,000 and the rest of Nigeria about ₦6,500-7,000, so Lagos orders help cover the others.
// Keep these in step with checkout.html.
export const DELIVERY_LAGOS = 3500;
export const DELIVERY_OTHER = 5500;
export const STATES = ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta",
  "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT (Abuja)", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara",
  "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"];
const zoneFee = (state) => (state === "Lagos" ? DELIVERY_LAGOS : DELIVERY_OTHER);
/** The delivery fee for an order: nothing for products with delivery included (when there are no extras). */
export const deliveryFee = (state, item, x) => (PRODUCTS[item]?.freeDelivery && !(x && hasExtras(x)) ? 0 : zoneFee(state));

/** The whole order's price in naira, delivery included. This is the only place a total is worked out.
 *  `delivery` is the delivery fee in naira (0 when nothing ships, and for orders started before delivery was charged). */
export function orderTotal(item, qty, x, delivery = 0, unit = PRODUCTS[item].price) {
  const p = PRODUCTS[item];
  return delivery + unit * qty + teeCount(x) * (p.teePrice || TEE_PRICE) + x.posters.length * (p.posterPrice || POSTER_PRICE) + (x.cards ? CARDS_PRICE : 0)
    + (x.adm && p.admAddon ? p.admAddon : 0);
}

export function available(key) {
  const p = PRODUCTS[key];
  return !!p && (!p.until || Date.now() < Date.parse(p.until)) && (p.needs || []).every((name) => process.env[name]);
}

function secretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
  return key;
}

/** Start a Paystack payment; returns { url, reference } for Paystack's payment page, or null. */
export async function initializeTransaction({ email, amountNaira, callbackUrl, metadata }) {
  const res = await fetch(`${PAYSTACK_API}/transaction/initialize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, amount: amountNaira * 100, currency: "NGN", callback_url: callbackUrl, metadata }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) {
    console.error("Paystack initialize failed", res.status, body?.message);
    return null;
  }
  return { url: body.data.authorization_url, reference: body.data.reference };
}

/**
 * Note a checkout that reached Paystack in Raindance Deliveries → Checkout started, so unfinished
 * orders can be followed up, and (signed copies only) add them to the MailerLite "checkout started"
 * group for the one reminder email. Never holds up the buyer: gives up after 3 seconds.
 */
export async function recordCheckoutStart(meta, reference, amount) {
  const product = PRODUCTS[meta.item];
  const payload = {
    form_name: "raindance-checkout-started", id: reference, created_at: new Date().toISOString(),
    data: { src: meta.src, product: (product ? product.name : meta.item) + (meta.adm ? " + A Decent Man (signed paperback)" : ""), qty: meta.qty, amount, name: meta.name,
      email: meta.email, phone: meta.phone, city: meta.city, state: meta.state },
  };
  const jobs = [forwardToSheet(payload)];
  if (meta.item === "signed") jobs.push(addToGroup(meta.email, meta.name, ML_CHECKOUT));
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 3000))]);
}

/** True when a verified payment really bought the A Decent Man ebook, so its files can be handed over. */
export function boughtAdmEbook(tx) {
  return !!tx && tx.status === "success" && tx.currency === "NGN" && tx.metadata?.item === "adm_ebook" &&
    tx.amount === PRODUCTS.adm_ebook.price * 100;
}

/** Ask Paystack directly what happened to a payment. */
export async function verifyTransaction(reference) {
  const res = await fetch(`${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secretKey()}` },
  }).catch((err) => { console.error("Paystack verify failed", err); return null; });
  if (!res) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) {
    console.error("Paystack verify failed", res.status, body?.message);
    return null;
  }
  return body.data;
}

/**
 * Record a paid order: a row in Raindance Deliveries → Sales, and the buyer added to the right
 * MailerLite group. When the payment is genuine and the amount matches, returns the product key
 * and whether the sheet saved it (`saved` false means call again later); otherwise returns null.
 * Safe to call more than once for the same payment.
 */
export async function recordOrder(tx) {
  const m = (tx && tx.metadata) || {};
  const product = PRODUCTS[m.item];
  const qty = Math.max(1, Math.min(Number(m.qty) || 1, product ? product.maxQty : 1));
  if (!tx || tx.status !== "success" || tx.currency !== "NGN" || !product) return null;
  const extras = cleanExtras(m.item, m);
  // Orders started before 25 Dec 2026 carry no `delivery` in their metadata and paid none.
  // Orders started after 26 Dec 2026 carry the unit `price` they were charged; older ones were at
  // `oldPrice` (when the product has one) with the zone delivery fee.
  const current = m.price && Number(m.price) === product.price;
  const unit = current || !product.oldPrice ? product.price : product.oldPrice;
  const delivery = !m.delivery ? 0 : current ? deliveryFee(m.state, m.item, extras) : zoneFee(m.state);
  const total = orderTotal(m.item, qty, extras, delivery, unit);
  if (tx.amount !== total * 100) {
    console.error("Paystack amount mismatch", { reference: tx.reference, item: m.item, qty, got: tx.amount });
    return null;
  }

  const email = String(tx.customer?.email || m.email || "").trim().toLowerCase();
  const data = {
    item: m.item, product: (tx.domain === "test" ? "TEST: " : "") + orderLabel(product, extras) + (delivery ? ` · delivery ₦${delivery.toLocaleString("en-NG")} paid` : m.delivery && current && product.freeDelivery ? " · delivery included" : "") + (m.src ? ` · src ${m.src}` : ""), qty, amount: total, name: m.name || "", email,
    phone: m.phone || "", address: m.address || "", city: m.city || "", state: m.state || "",
    tee_size: teeSummary(extras) || m.tee_size || "",
  };

  const created_at = tx.paid_at || new Date().toISOString();
  const [saved, patronSaved] = await Promise.all([
    forwardToSheet({ form_name: "raindance-sale", id: tx.reference, created_at, data }),
    m.item !== "patron" || forwardToSheet({
      form_name: "raindance-patron", id: tx.reference, created_at,
      data: {
        name: data.name, email, social_handle: m.social_handle, distribution: m.distribution,
        address: m.patron_address, delivery_phone: data.phone, copies_sponsored: 25,
      },
    }),
    // rd_format and the "checkout started" group belong to Raindance, so an A Decent Man order leaves them alone.
    product.book === "adm" ? addToGroup(email, data.name, product.group)
      : addToMailerLite(email, data.name, m.item, [product.group, product.extraGroup].filter(Boolean)),
    product.book === "adm" || removeFromGroup(email, ML_CHECKOUT),
    sendMetaPurchase(tx, m, email, total),
  ]);
  return { item: m.item, saved: saved && patronSaved };
}

// Meta Conversions API (27 Dec 2026): tell Meta about a sale only once Paystack has confirmed the money.
// The event id is the Paystack reference, the same one the thank-you page sends, so Meta counts each
// sale once however many times it hears about it (this runs from both the return and the webhook).
// Without META_CAPI_TOKEN it does nothing. It never stops an order being recorded.
const META_PIXEL = "1912184123065613";
const sha = (v) => (v ? createHash("sha256").update(v).digest("hex") : undefined);
function metaPhone(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("0") && d.length === 11) d = "234" + d.slice(1);
  return d.length >= 10 ? d : "";
}
const lowerNoSpace = (v) => String(v || "").toLowerCase().replace(/[^a-z]/g, "");
async function sendMetaPurchase(tx, m, email, total) {
  const token = process.env.META_CAPI_TOKEN, testCode = process.env.META_TEST_CODE;
  if (!token || (tx.domain === "test" && !testCode)) return true;
  const [first, ...rest] = String(m.name || "").trim().split(/\s+/);
  const user_data = {
    em: [sha(email)].filter(Boolean), ph: [sha(metaPhone(m.phone))].filter(Boolean),
    fn: [sha(lowerNoSpace(first))].filter(Boolean), ln: [sha(lowerNoSpace(rest.join("")))].filter(Boolean),
    ct: [sha(lowerNoSpace(m.city))].filter(Boolean), st: [sha(lowerNoSpace(m.state))].filter(Boolean), country: [sha("ng")],
    client_ip_address: m.ip || undefined, client_user_agent: m.ua || undefined,
    fbp: m.fbp || undefined, fbc: m.fbc || undefined,
  };
  const paid = Date.parse(tx.paid_at || "") || Date.now();
  const body = {
    data: [{
      event_name: "Purchase", event_time: Math.floor(paid / 1000), event_id: "purchase-" + tx.reference,
      action_source: "website", event_source_url: "https://gilbertbassey.com/raindance/order-complete",
      user_data,
      custom_data: { currency: "NGN", value: total, content_ids: [PRODUCTS[m.item].book === "adm" ? "a-decent-man" : "ali-raindance"], content_name: m.item, order_id: tx.reference },
    }],
  };
  if (testCode) body.test_event_code = testCode;
  try {
    const res = await fetch(`https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}/${META_PIXEL}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!res.ok) console.error(`sale ${tx.reference}: Meta Conversions API replied ${res.status} ${(await res.text()).slice(0, 300)}`);
    return true;
  } catch (e) {
    console.error(`sale ${tx.reference}: Meta Conversions API failed`, e.message);
    return true;
  }
}

// One line for the Sales sheet's Product column, so whoever packs the order sees everything in it.
function orderLabel(product, x) {
  const parts = [product.name];
  if (x.tees.length) parts.push(`${teeCount(x) === 1 ? "Rainmaker tee" : "Rainmaker tees"} (${teeSummary(x)})`);
  x.posters.forEach((id) => parts.push(`Poster: ${POSTERS[id]}`));
  if (x.cards) parts.push("Character cards and Sentinel front page");
  if (x.adm) parts.push("A Decent Man (signed paperback)");
  return parts.join(" + ");
}

async function forwardToSheet(payload) {
  const url = process.env.DELIVERIES_HOOK_URL;
  if (!url) { console.error("DELIVERIES_HOOK_URL is not set; sale", payload.id, "not recorded in the sheet"); return false; }
  try {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), redirect: "follow",
    });
    const reply = (await res.text()).trim();
    if (reply === "ok") return true;
    console.error(`sale ${payload.id}: sheet replied ${res.status} "${reply.slice(0, 200)}"`);
  } catch (err) {
    console.error(`sale ${payload.id}: ${err}`);
  }
  return false;
}

/** Add someone to one MailerLite group without touching their other fields. */
async function addToGroup(email, name, group) {
  const key = process.env.MAILERLITE_API_KEY;
  if (!key) return;
  try {
    const res = await fetch(`${ML_API}/subscribers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, fields: name ? { name } : {}, groups: [group] }),
    });
    if (!res.ok) console.error("MailerLite group add failed", res.status, (await res.text()).slice(0, 200));
  } catch (err) {
    console.error("MailerLite group add failed", err);
  }
}

/** Take someone out of a MailerLite group (e.g. "checkout started" once they've paid). */
async function removeFromGroup(email, group) {
  const key = process.env.MAILERLITE_API_KEY;
  if (!key) return;
  const headers = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  try {
    const found = await fetch(`${ML_API}/subscribers/${encodeURIComponent(email)}`, { headers });
    if (!found.ok) return;
    const id = (await found.json()).data.id;
    const res = await fetch(`${ML_API}/subscribers/${id}/groups/${group}`, { method: "DELETE", headers });
    if (!res.ok && res.status !== 404) console.error("MailerLite group remove failed", res.status);
  } catch (err) {
    console.error("MailerLite group remove failed", err);
  }
}

async function addToMailerLite(email, name, item, groups) {
  const key = process.env.MAILERLITE_API_KEY;
  if (!key) { console.error("MAILERLITE_API_KEY is not set;", email, "not added to MailerLite"); return; }
  try {
    const res = await fetch(`${ML_API}/subscribers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, fields: { name, rd_format: item }, groups }),
    });
    if (!res.ok) console.error("MailerLite add failed", res.status, (await res.text()).slice(0, 200));
  } catch (err) {
    console.error("MailerLite add failed", err);
  }
}
