// Supabase Edge Function: fetch-recipe
// Reads the recipe from a website link (Food Network, Allrecipes, most blogs)
// using the structured recipe data those sites publish for search engines,
// and the caption from social posts (TikTok reliably; Instagram, YouTube,
// Facebook and Pinterest when they allow it).
// Only signed-in members of the recipe box can use it.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// ---- Recipe extraction (plain JavaScript inside, no types needed) ----
function minutesOf(iso) {
  if (!iso || typeof iso !== "string") return 0;
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return 0;
  return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
}
function textOf(x) {
  return String(x ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, " ").trim();
}
function stepsOf(x) {
  const out = [];
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string") { v.split(/\n+/).map(textOf).filter(Boolean).forEach((s) => out.push(s)); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v.itemListElement) { walk(v.itemListElement); return; }
    if (v.text) { out.push(textOf(v.text)); return; }
    if (v.name) out.push(textOf(v.name));
  };
  walk(x);
  return out;
}
function imageOf(x) {
  if (!x) return "";
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return imageOf(x[0]);
  return x.url || x.contentUrl || "";
}
function listOf(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.flatMap(listOf);
  return String(x).split(",").map((s) => textOf(s).toLowerCase()).filter(Boolean);
}
function findRecipe(node) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n); if (r) return r; } return null; }
  const t = node["@type"];
  if (t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"))) return node;
  return findRecipe(node["@graph"]) || findRecipe(node.mainEntity) || null;
}
export function extractRecipe(html, pageUrl) {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const b of blocks) {
    let data;
    try { data = JSON.parse(b[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, "")); } catch { continue; }
    const r = findRecipe(data);
    if (!r) continue;
    const yieldRaw = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
    const serves = String(yieldRaw ?? "").match(/\d+/)?.[0] || "";
    let image = imageOf(r.image);
    try { if (image) image = new URL(image, pageUrl).href; } catch { image = ""; }
    return {
      title: textOf(r.name),
      ingredients: (r.recipeIngredient || r.ingredients || []).map(textOf).filter(Boolean),
      steps: stepsOf(r.recipeInstructions),
      minutes: minutesOf(r.totalTime) || (minutesOf(r.prepTime) + minutesOf(r.cookTime)),
      serves,
      image,
      keywords: [...new Set([...listOf(r.keywords), ...listOf(r.recipeCategory), ...listOf(r.recipeCuisine)])].slice(0, 20),
      description: textOf(r.description).slice(0, 600),
    };
  }
  return null;
}

// ---- Social posts: get the caption (TikTok reliably; others best effort) ----
const SOCIAL = /(^|\.)(tiktok\.com|instagram\.com|facebook\.com|fb\.watch|youtube\.com|youtu\.be|pinterest\.[a-z.]+|pin\.it|threads\.net)$/i;
function metaOf(html, name) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = {};
    for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) attrs[m[1].toLowerCase()] = m[2] ?? m[3];
    if ((attrs.property || attrs.name || "").toLowerCase() === name.toLowerCase() && attrs.content) return textOf(attrs.content);
  }
  return "";
}
function cleanCaption(c) {
  // Instagram style: "123 likes, 4 comments - user on May 1, 2025: "the caption""
  const m = c.match(/^[\d.,KkMm]+\s+likes?,.*?:\s*["“](.*)["”]\.?$/s);
  return (m ? m[1] : c).trim();
}
async function socialCaption(u) {
  const host = u.hostname.replace(/^www\./, "");
  const get = (url, ua) => fetch(url, { headers: { "User-Agent": ua, "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(10000) });
  if (/tiktok\.com$/.test(host)) {
    const r = await get("https://www.tiktok.com/oembed?url=" + encodeURIComponent(u.href), "Mozilla/5.0");
    if (r.ok) { const d = await r.json(); if (d.title) return { caption: d.title, author: d.author_name || "" }; }
  }
  if (/youtube\.com$|youtu\.be$/.test(host)) {
    const r = await get(u.href, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36");
    if (r.ok) {
      const html = await r.text();
      const d = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
      const title = metaOf(html, "og:title");
      let desc = "";
      try { desc = d ? JSON.parse('"' + d[1] + '"') : ""; } catch { desc = ""; }
      if (desc || title) return { caption: [title, desc || metaOf(html, "og:description")].filter(Boolean).join("\n"), author: "" };
    }
  }
  // Instagram, Facebook, Pinterest, Threads: read the preview text these sites give link previews.
  for (const ua of ["facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"]) {
    try {
      const r = await get(u.href, ua);
      if (!r.ok) continue;
      const html = (await r.text()).slice(0, 3_000_000);
      const recipe = extractRecipe(html, r.url || u.href);
      if (recipe && (recipe.ingredients.length || recipe.steps.length)) return { recipe };
      const cap = cleanCaption(metaOf(html, "og:description") || metaOf(html, "description"));
      const title = metaOf(html, "og:title");
      if (cap && cap.length > 40) return { caption: cap, title, author: "" };
    } catch { /* try the next way */ }
  }
  return null;
}

// ---- Safety: only public web pages ----
function allowed(u) {
  if (!/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.includes(":")) return false;
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: member } = await sb.rpc("is_member");
    if (member !== true) return json({ error: "not_member" }, 403);

    const { url } = await req.json();
    let u;
    try { u = new URL(url); } catch { return json({ error: "bad_url" }, 400); }
    if (!allowed(u)) return json({ error: "bad_url" }, 400);

    if (SOCIAL.test(u.hostname)) {
      const got = await socialCaption(u);
      if (got?.recipe) return json({ recipe: got.recipe });
      if (got?.caption) return json({ caption: got.caption, title: got.title || "", author: got.author || "" });
      return json({ error: "no_caption" }, 404);
    }

    const res = await fetch(u.href, {
      headers: {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return json({ error: "fetch_failed", status: res.status }, 502);
    const html = (await res.text()).slice(0, 4_000_000);
    const recipe = extractRecipe(html, res.url || u.href);
    if (!recipe || (!recipe.ingredients.length && !recipe.steps.length)) return json({ error: "no_recipe" }, 404);
    return json({ recipe });
  } catch (e) {
    return json({ error: "server_error", detail: String(e?.message || e).slice(0, 200) }, 500);
  }
});
