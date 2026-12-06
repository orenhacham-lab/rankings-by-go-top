// Imports one hand-written blog article as an UNPUBLISHED draft. The article JSON (already gated
// locally by scripts/blog-stock/gate.ts) is read from the public GitHub repo at a given commit.
// Called from SQL through pg_net with the token kept in Supabase Vault. Never publishes.
import { createClient } from "npm:@supabase/supabase-js@2.45.0";

Deno.serve(async (req) => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data: ok } = await supabase.rpc("backup_check_token", {
    p_token: req.headers.get("x-backup-token") ?? "",
  });
  if (ok !== true) return new Response("unauthorized", { status: 401 });

  const body = await req.json().catch(() => ({}));
  const sha = String(body.sha ?? "");
  const path = String(body.path ?? "");
  if (!/^[0-9a-f]{7,40}$/.test(sha) || !/^scripts\/blog-stock\/articles\/[a-zA-Z-]+\/final\.json$/.test(path)) {
    return new Response("bad input", { status: 400 });
  }
  const res = await fetch(`https://raw.githubusercontent.com/orenhacham-lab/rankings-by-go-top/${sha}/${path}`);
  if (!res.ok) return new Response(`fetch ${res.status}`, { status: 502 });
  const a = await res.json();

  const { data: existing } = await supabase.from("articles").select("id, is_published").eq("slug", a.slug).maybeSingle();
  if (existing?.is_published) return Response.json({ skipped: "published", slug: a.slug });
  const row = {
    locale: a.locale, title: a.title, slug: a.slug, excerpt: a.excerpt, content: a.html,
    meta_title: a.metaTitle, meta_description: a.metaDescription, author: "אורן חכם",
    is_published: false, featured_image_url: a.featuredImageUrl, featured_image_alt: a.title,
  };
  const q = existing
    ? supabase.from("articles").update(row).eq("id", existing.id).select("id").single()
    : supabase.from("articles").insert([row]).select("id").single();
  const { data, error } = await q;
  if (error) return new Response(`db ${error.message.slice(0, 120)}`, { status: 500 });
  console.log(`[blog-stock-import] ${a.locale} ${a.slug} ${existing ? "updated" : "inserted"}`);
  return Response.json({ id: data.id, slug: a.slug, action: existing ? "updated" : "inserted" });
});
