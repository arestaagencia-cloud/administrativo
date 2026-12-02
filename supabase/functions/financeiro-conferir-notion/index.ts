// Conferência com o Notion: lê os RESULTADOS das fórmulas e rollups do financeiro antigo (meses, categorias,
// reservas) e guarda na tabela privada fin_notion_conferencia, para comparar com as contas do Hub.
// Chamado pelo workflow "Financeiro · conferir com o Notion" (x-notion-token). Devolve só contagens (log público).
import { createClient } from "jsr:@supabase/supabase-js@2";

const BASES: Record<string, string> = {
  meses: "73475dca2d4343e4bc650e0561a87637",
  categorias: "3c098b9d71594b53a5f4cdded49085df",
  reservas: "807f62202c184db1a615fb085c460991",
};
// deno-lint-ignore no-explicit-any
type P = any;
const id = (x: string) => String(x).replace(/-/g, "");
function valor(p: P): unknown {
  if (!p) return null;
  if (p.type === "formula") return p.formula?.[p.formula?.type] ?? null;
  if (p.type === "rollup") { const r = p.rollup; return r?.type === "array" ? (r.array || []).length : r?.[r?.type] ?? null; }
  if (p.type === "number") return p.number;
  if (p.type === "checkbox") return p.checkbox;
  if (p.type === "select") return p.select?.name ?? null;
  if (p.type === "relation") return (p.relation || []).length;
  return undefined;
}

Deno.serve(async (req) => {
  const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const token = req.headers.get("x-notion-token") || "";
  if (!token) return json({ erro: "sem token do Notion" }, 401);
  const notion = (c: string, corpo?: unknown) => fetch(`https://api.notion.com/v1/${c}`, {
    method: corpo ? "POST" : "GET", body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
  });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const res: Record<string, number> = {};
  try {
    for (const [base, d] of Object.entries(BASES)) {
      const linhas: P[] = [];
      let cursor: string | undefined;
      do {
        const r = await notion(`databases/${d}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
        if (!r.ok) throw new Error(`${base}: Notion respondeu ${r.status}`);
        const j = await r.json();
        for (const pg of j.results) {
          const v: Record<string, unknown> = {};
          let titulo = "";
          for (const [k, p] of Object.entries(pg.properties as Record<string, P>)) {
            if (p.type === "title") { titulo = (p.title || []).map((t: P) => t.plain_text).join(""); continue; }
            const x = valor(p); if (x !== undefined) v[k] = x;
          }
          linhas.push({ base, notion_id: id(pg.id), titulo, valores: v, lido_em: new Date().toISOString() });
        }
        cursor = j.has_more ? j.next_cursor : undefined;
      } while (cursor);
      const { error } = await db.from("fin_notion_conferencia").upsert(linhas, { onConflict: "base,notion_id" });
      if (error) throw new Error(error.message);
      res[base] = linhas.length;
    }
    return json({ ok: true, lidos: res });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 500);
  }
});
