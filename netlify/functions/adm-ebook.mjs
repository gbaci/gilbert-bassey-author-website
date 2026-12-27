// The download buttons on the thank-you page for the A Decent Man ebook
// (/.netlify/functions/adm-ebook?ref=<Paystack reference>&f=pdf or epub).
// We ask Paystack whether that payment bought the ebook, and only then send the buyer to the file.
// The file links are private: they live in Netlify's environment variables (ADM_EBOOK_PDF,
// ADM_EBOOK_EPUB), never in this repo, which is published whole.

import { verifyTransaction, boughtAdmEbook } from "../lib/raindance-shop.mjs";

export const handler = async (event) => {
  const { ref, f } = event.queryStringParameters || {};
  const file = f === "epub" ? process.env.ADM_EBOOK_EPUB : process.env.ADM_EBOOK_PDF;
  const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
  if (ref && file && boughtAdmEbook(await verifyTransaction(ref))) {
    return { statusCode: 302, headers: { Location: file, "Cache-Control": "no-store" }, body: "" };
  }
  return { statusCode: 403, headers, body: "We couldn't confirm this payment. Please email gilbert@gilbertbassey.com with your Paystack reference, and we'll send your ebook." };
};
