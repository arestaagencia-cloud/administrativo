// Importa o financeiro do Notion (Nova Organização Financeira) para as tabelas fin_* do Supabase.
// Chamado pelo workflow "Financeiro · importar do Notion" do repositório entregas, que manda o NOTION_TOKEN do
// "Robô ArestAgência" no cabeçalho x-notion-token. Pode rodar de novo: o que já foi importado não é alterado
// (edições feitas no Hub ficam). Não devolve nenhum lançamento, só contagens (nem valores) (o log do GitHub é público).
import { createClient } from "jsr:@supabase/supabase-js@2";

const DB = {
  meses: "73475dca2d4343e4bc650e0561a87637",
  entradas: "b550cf4783a5416bbdf6a83d3aed44f9",
  saidas: "e9c5ec28cb664be7a9680dbd846970d1",
  categorias: "3c098b9d71594b53a5f4cdded49085df",
  bancos: "6fb5a29f5cf14e1093c80c2bcbe438fc",
  reservas: "807f62202c184db1a615fb085c460991",
  movs: "f56be6dc27ee43b6924e1621c5626c72",
};
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const STATUS: Record<string, string> = { "Pago": "pago", "Aguardando": "aguardando", "Futuro": "futuro" };
const AUTOR = "Importado do Notion";

// deno-lint-ignore no-explicit-any
type P = any;
const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const id = (x: string) => String(x).replace(/-/g, "");
const texto = (p: P) => (p?.rich_text || p?.title || []).map((t: P) => t.plain_text).join("").trim() || null;
const rel = (p: P) => (p?.relation || []).map((r: P) => id(r.id));
function competenciaDoTitulo(t: string | null) {  // "10. Outubro 2026" -> "2026-10"
  const s = sem(t || ""), ano = s.match(/(20\d\d)/)?.[1];
  const mi = MESES.findIndex((m) => s.includes(m));
  return ano && mi >= 0 ? `${ano}-${String(mi + 1).padStart(2, "0")}` : null;
}

Deno.serve(async (req) => {
  const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const token = req.headers.get("x-notion-token") || "";
  if (!token) return json({ erro: "sem token do Notion" }, 401);
  const notion = (caminho: string, corpo?: unknown) => fetch(`https://api.notion.com/v1/${caminho}`, {
    method: corpo ? "POST" : "GET", body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
  });
  const sem_acesso: string[] = [];
  for (const [nome, d] of Object.entries(DB)) { const t = await notion(`databases/${d}`); if (!t.ok) sem_acesso.push(`${nome} (${t.status})`); }
  if (sem_acesso.length) return json({ erro: "O Robô ArestAgência não lê: " + sem_acesso.join(", ") + ". Conecte-o à página Nova Organização Financeira." }, 403);

  async function tudo(d: string) {
    const out: P[] = [];
    let cursor: string | undefined;
    do {
      const r = await notion(`databases/${d}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      if (!r.ok) throw new Error(`Notion respondeu ${r.status}`);
      const j = await r.json();
      out.push(...j.results);
      cursor = j.has_more ? j.next_cursor : undefined;
    } while (cursor);
    return out;
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // deno-lint-ignore no-explicit-any
  async function grava(tabela: string, linhas: any[]) {
    let novos = 0;
    for (let i = 0; i < linhas.length; i += 300) {
      const { data, error } = await db.from(tabela).upsert(linhas.slice(i, i + 300), { onConflict: "notion_id", ignoreDuplicates: true }).select("id");
      if (error) throw new Error(`${tabela}: ${error.message}`);
      novos += data?.length || 0;
    }
    return novos;
  }
  async function mapa(tabela: string) {  // notion_id -> id do Supabase
    const { data } = await db.from(tabela).select("id,notion_id").not("notion_id", "is", null);
    return Object.fromEntries((data || []).map((r: P) => [r.notion_id, r.id]));
  }

  try {
    const res: Record<string, unknown> = {};
    // meses (só para saber a competência de cada lançamento)
    const meses = await tudo(DB.meses);
    const COMP: Record<string, string | null> = {};
    for (const m of meses) COMP[id(m.id)] = competenciaDoTitulo(texto(m.properties["Mês"]));

    // categorias e bancos
    const cats = (await tudo(DB.categorias)).map((c) => ({
      notion_id: id(c.id), nome: texto(c.properties["Nome"]) || "(sem nome)",
      tipo: c.properties["Tipo"]?.select?.name === "Entrada" ? "entrada" : "saida",
    }));
    res.categorias = await grava("fin_categorias", cats);
    const bancos = (await tudo(DB.bancos)).map((b) => ({ notion_id: id(b.id), nome: texto(b.properties["Nome"]) || "(sem nome)" }));
    res.bancos = await grava("fin_bancos", bancos);
    const CAT = await mapa("fin_categorias"), BAN = await mapa("fin_bancos");

    // lançamentos
    let semData = 0, semComp = 0;
    const lanc: P[] = [];
    for (const [tipo, d] of [["entrada", DB.entradas], ["saida", DB.saidas]] as const) {
      for (const pg of await tudo(d)) {
        const pr = pg.properties, data = pr["Data"]?.date?.start?.slice(0, 10) || pg.created_time.slice(0, 10);
        if (!pr["Data"]?.date?.start) semData++;
        const comp = rel(pr["Mês"]).map((m: string) => COMP[m]).find(Boolean);
        if (!comp) semComp++;
        const valor = Math.abs(Number(pr["Valor"]?.number || 0));
        lanc.push({
          notion_id: id(pg.id), tipo, descricao: (texto(pr["Descrição"]) || "(sem descrição)").slice(0, 300),
          valor, data, competencia: comp || data.slice(0, 7),
          status: STATUS[pr["Status"]?.select?.name] || "pago",
          categoria_id: CAT[rel(pr["Categoria"])[0]] || null, banco_id: BAN[rel(pr["Banco"])[0]] || null,
          criado_por: AUTOR, atualizado_por: AUTOR, criado_em: pg.created_time, atualizado_em: pg.last_edited_time,
        });
      }
    }
    res.lancamentos_lidos = lanc.length;
    res.lancamentos_novos = await grava("fin_lancamentos", lanc);
    res.sem_data_no_notion = semData;
    res.sem_mes_no_notion = semComp;

    // reservas
    const reservas = (await tudo(DB.reservas)).map((r) => ({ notion_id: id(r.id), nome: texto(r.properties["Nome"]) || "(sem nome)" }));
    res.reservas = await grava("fin_reservas", reservas);
    const RES = await mapa("fin_reservas");
    const movs: P[] = [];
    for (const pg of await tudo(DB.movs)) {
      const pr = pg.properties, data = pr["Data"]?.date?.start?.slice(0, 10) || pg.created_time.slice(0, 10);
      const reserva_id = RES[rel(pr["Categoria"])[0]];
      if (!reserva_id) continue;
      movs.push({
        notion_id: id(pg.id), reserva_id, tipo: pr["Tipo"]?.select?.name === "Resgate" ? "resgate" : "aplicacao",
        descricao: texto(pr["Descrição"]), valor: Math.abs(Number(pr["Valor"]?.number || 0)), data,
        competencia: rel(pr["Mês"]).map((m: string) => COMP[m]).find(Boolean) || data.slice(0, 7),
        status: STATUS[pr["Status"]?.select?.name] || "pago",
        criado_por: AUTOR, atualizado_por: AUTOR, criado_em: pg.created_time, atualizado_em: pg.last_edited_time,
      });
    }
    res.movimentacoes_reserva = await grava("fin_reserva_mov", movs);
    return json({ ok: true, ...res });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 500);
  }
});
