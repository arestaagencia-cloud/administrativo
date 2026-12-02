// Importa o "Calendário Geral" do Notion para a tabela agenda (uma vez; registros já importados não são tocados).
// Chamado pelo workflow "Agenda · importar do Notion" do repositório entregas, que manda o NOTION_TOKEN do
// "Robô ArestAgência" no cabeçalho x-notion-token. Sem um token que leia essa database, nada acontece.
import { createClient } from "jsr:@supabase/supabase-js@2";

const DB = "73b868ef-ff50-4531-93ca-9a72faf760ee";
// pessoas que saíram do workspace do Notion: identificadas pelos registros de férias/folgas
const PESSOAS: Record<string, string> = {
  "70c16dfb": "Amon", "de7df25b": "Kayky", "a61fdafb": "Júlia", "2fbd872b": "Jefferson", "e0cdbec7": "Maria Cecília",
};
const TIPO: Record<string, string> = { "Captação": "captacao", "Evento Interno": "evento_interno", "Reunião Online": "reuniao_online", "Locação Estúdio": "locacao_estudio" };
const STATUS: Record<string, string> = { "Reserva": "confirmada", "Concluído": "realizada", "Cancelada -": "cancelada_sem_cobranca", "Cancelada +": "cancelada_com_cobranca" };
const PER: Record<string, string> = { "Manhã": "manha", "Tarde": "tarde", "Noite": "noite" };

// deno-lint-ignore no-explicit-any
type P = any;
const texto = (p: P) => (p?.rich_text || p?.title || []).map((t: P) => t.plain_text).join("").trim() || null;
function local(iso: string) {  // "2024-11-18T15:00:00.000-03:00" -> { d: "2024-11-18", h: "15:00" } em Brasília
  if (!iso.includes("T")) return { d: iso.slice(0, 10), h: null as string | null };
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const [d, h] = f.format(new Date(iso)).split(" ");
  return { d, h: h === "24:00" ? "00:00" : h };
}
function horaDoTexto(s: string | null) {  // "Valen 9h", "Reunião 14:30", "13h Reunião"
  const m = (s || "").match(/(?:^|\D)([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?(?!\d)/i);
  return m ? `${m[1].padStart(2, "0")}:${m[2] || "00"}` : null;
}

function converter(pg: P) {
  const pr = pg.properties || {};
  const titulo = texto(pr["Nome"]) || "(sem nome)";
  const dt = pr["Data"]?.date;
  if (!dt?.start) return null;
  const ini = local(dt.start), fim = dt.end ? local(dt.end) : null;
  const ordem = pr["Ordem"]?.select?.name;
  const tipo = TIPO[ordem] || (/f[eé]rias|folga|anivers|recesso/i.test(titulo) ? "evento_interno" : "captacao");
  const horarioTxt = texto(pr["Horário"]);
  const objetivo = [texto(pr["Objetivo"]), horarioTxt && !horaDoTexto(horarioTxt) ? `Horário: ${horarioTxt}` : null].filter(Boolean).join("\n") || null;
  return {
    notion_id: String(pg.id).replace(/-/g, ""),
    titulo: titulo.slice(0, 200), tipo,
    status: STATUS[pr["Status"]?.status?.name] || "pre_reserva",
    clientes: (pr["Cliente"]?.multi_select || []).map((o: P) => o.name),
    data_inicio: ini.d,
    data_fim: fim && fim.d > ini.d ? fim.d : null,
    hora_inicio: ini.h || horaDoTexto(horarioTxt) || horaDoTexto(titulo),
    hora_fim: fim?.h || null,
    periodo: (pr["Período"]?.multi_select || []).map((o: P) => PER[o.name]).filter(Boolean),
    equipe: (pr["Equipe"]?.people || []).map((u: P) => PESSOAS[String(u.id).slice(0, 8)] || u.name || `A identificar ${String(u.id).slice(0, 4)}`),
    local: texto(pr["Local"]), uniforme: !!pr["Uniforme"]?.checkbox, objetivo,
    relatorio: texto(pr["Relatório da Captação"]),
    entrada_real: horaDoTexto(texto(pr["Horário de Chegada no Escritório"])),
    saida_real: horaDoTexto(texto(pr["Horário de Saída"])),
    deslocamento: texto(pr["Tempo de Deslocamento"]), distancia: texto(pr["Distância Estimada"]),
    prazo_entrega: pr["Prazo de Entrega"]?.date?.start?.slice(0, 10) || null,
    criado_por: "Importado do Notion", atualizado_por: "Importado do Notion",
    criado_em: pg.created_time, atualizado_em: pg.last_edited_time,
  };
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
  const teste = await notion(`databases/${DB}`);
  if (!teste.ok) return json({ erro: `o token não lê o Calendário Geral (${teste.status}). Conecte o Robô ArestAgência à database.` }, 403);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let lidos = 0, semData = 0, gravados = 0, cursor: string | undefined;
  const lote: unknown[] = [];
  do {
    const r = await notion(`databases/${DB}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    if (!r.ok) return json({ erro: `Notion respondeu ${r.status}`, lidos }, 502);
    const j = await r.json();
    for (const pg of j.results) {
      lidos++;
      const c = converter(pg);
      if (c) lote.push(c); else semData++;
    }
    cursor = j.has_more ? j.next_cursor : undefined;
  } while (cursor);
  for (let i = 0; i < lote.length; i += 200) {
    const { data, error } = await db.from("agenda").upsert(lote.slice(i, i + 200), { onConflict: "notion_id", ignoreDuplicates: true }).select("id");
    if (error) return json({ erro: error.message, lidos, gravados }, 500);
    gravados += data?.length || 0;
  }
  return json({ ok: true, lidos, sem_data: semData, novos: gravados, ja_existiam: lote.length - gravados });
});
