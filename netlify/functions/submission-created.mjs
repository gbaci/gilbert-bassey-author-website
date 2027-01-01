// Netlify runs this automatically after every verified form submission on the site
// (a function named "submission-created" is an event trigger, not a public page).
// It forwards the entry to the Google Apps Script that keeps that form's sheet.
//
// Why not Netlify's "HTTP POST request" notification? Apps Script answers every POST with a
// redirect, which Netlify counts as a failure: it resends the entry and, after 6 tries,
// switches the notification off. fetch() follows the redirect properly.
//
// The two private script URLs (they contain keys) live in Netlify → Site configuration →
// Environment variables, never in this file. See wip/RAINDANCE-DELIVERIES.md.

const ROUTES = {
  "raindance-claim": "CLAIMS_HOOK_URL",           // Reader Rewards → "Raindance claims" sheet
  "raindance-redeem": "CLAIMS_HOOK_URL",          // Reader Rewards redemptions → the same sheet's Redemptions tab
  "raindance-arc": "DELIVERIES_HOOK_URL",         // review copies → "Raindance Deliveries" / ARC reviewers
  "raindance-beta-address": "DELIVERIES_HOOK_URL", // beta copies → "Raindance Deliveries" / Beta readers
  "raindance-patron": "DELIVERIES_HOOK_URL",       // founding patrons → "Raindance Deliveries" / Founding patrons
  "raindance-signed-copy": "DELIVERIES_HOOK_URL",  // Meta ad: 50 free signed copies → "Raindance Deliveries" / Ad signed copies
  "raindance-sample": "DELIVERIES_HOOK_URL",       // two free sample chapters → "Raindance Deliveries" / Free chapters
};

// Forms whose sign-ups also join a MailerLite group (so launch and sales emails can reach them).
// Uses the same MAILERLITE_API_KEY environment variable as the checkout. Group IDs are not secret.
const ML_API = "https://connect.mailerlite.com/api";
const ML_GROUPS = {
  "raindance-signed-copy": "207636803953362328",          // MailerLite group "rd signed-copy ad"
  "raindance-sample": "207831589184341304",               // /raindance/chapters → "rd sample chapters" (3 welcome emails, the PDF)
  "adm-chapters": "208029673338177413",                   // /read-a-decent-man → "adm: free chapters" (the link back to the chapters)
};

async function addToMailerLite(payload) {
  const group = ML_GROUPS[payload.form_name];
  const key = process.env.MAILERLITE_API_KEY;
  const d = payload.data || {};
  const email = String(d.email || "").trim().toLowerCase();
  if (!group || !email) return;
  if (!key) { console.error(`MAILERLITE_API_KEY is not set; ${payload.form_name} entry ${payload.id} not added`); return; }
  try {
    const res = await fetch(`${ML_API}/subscribers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        email,
        // Only send fields that were filled in, so a blank never wipes what MailerLite already has.
        fields: Object.fromEntries(Object.entries({ name: String(d.name || "").trim(), country: String(d.country || "").trim() }).filter(([, v]) => v)),
        groups: [group],
      }),
    });
    if (!res.ok) console.error(`${payload.form_name} entry ${payload.id}: MailerLite replied ${res.status} ${(await res.text()).slice(0, 200)}`);
  } catch (err) {
    console.error(`${payload.form_name} entry ${payload.id}: MailerLite ${err}`);
  }
}

export const handler = async (event) => {
  const payload = JSON.parse(event.body || "{}").payload || {};
  await addToMailerLite(payload);
  const envName = ROUTES[payload.form_name];
  if (!envName) return { statusCode: 200, body: "no route" };

  const url = process.env[envName];
  if (!url) {
    console.error(`${envName} is not set; ${payload.form_name} entry ${payload.id} not forwarded`);
    return { statusCode: 200, body: "not configured" };
  }

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });
    const reply = (await res.text()).trim();
    if (reply !== "ok" && reply !== "ignored") {
      console.error(`${payload.form_name} entry ${payload.id}: script replied ${res.status} "${reply.slice(0, 200)}"`);
    }
  } catch (err) {
    console.error(`${payload.form_name} entry ${payload.id}: ${err}`);
  }
  return { statusCode: 200, body: "done" };
};
