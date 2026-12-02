// Agenda da Operação Logística (substitui o "Calendário Geral" do Notion).
// Acesso: mesmo login do Hub. Toda a equipe (quem abre a "Chave do Hub" no Drive) lista, cria e edita.
// POST { acao: "listar" }                 -> { itens, pessoas, clientes }
// POST { acao: "salvar", item }           -> cria (sem id) ou atualiza (com id); devolve o item
// POST { acao: "apagar", id }             -> esconde (apagado_em); dá para restaurar
// POST { acao: "restaurar", id }
import { createClient } from "jsr:@supabase/supabase-js@2";

const CLIENT_ID = "256356066322-476aa8jqbm3o19838bbuob4njl62cahr.apps.googleusercontent.com";
const CHAVE_HUB = "1jE8Z7Ew4q1O3lwe1vfJJB1acgvKWvNrSUWuV3Gd14KE";
const ORIGENS = ["https://hub.arestagencia.com.br", "https://entregas.arestagencia.com.br", "http://localhost:8812"];
const TIPOS = ["captacao", "reuniao_online", "locacao_estudio", "outro"];
const STATUS = ["pre_reserva", "confirmada", "realizada", "cancelada_com_cobranca", "cancelada_sem_cobranca"];
const PERIODOS = ["manha", "tarde", "noite"];
const CAMPOS = "id,titulo,tipo,status,clientes,data_inicio,data_fim,hora_inicio,hora_fim,periodo,local,equipe,uniforme,objetivo,relatorio,entrada_real,saida_real,deslocamento,distancia,prazo_entrega,notion_id,criado_por,criado_em,atualizado_por,atualizado_em";

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "x-google-token, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

async function quemE(token: string) {
  if (!token || token.length > 4096) return null;
  const ti = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  if (!ti.ok) return null;
  const info = await ti.json();
  if (info.azp !== CLIENT_ID && info.aud !== CLIENT_ID) return null;
  const H = { Authorization: `Bearer ${token}` };
  const ch = await fetch(`https://www.googleapis.com/drive/v3/files/${CHAVE_HUB}?fields=id&supportsAllDrives=true`, { headers: H });
  if (!ch.ok) return null;
  const ab = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,photoLink)", { headers: H });
  const u = ab.ok ? (await ab.json()).user || {} : {};
  return { email: String(u.emailAddress || "").toLowerCase(), nome: u.displayName || "", foto: u.photoLink || "" };
}

const txt = (v: unknown, max = 2000) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};
const lista = (v: unknown, max = 30) =>
  (Array.isArray(v) ? v : []).map((x) => String(x ?? "").trim().slice(0, 120)).filter(Boolean).slice(0, max);
const data = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const hora = (v: unknown) => (/^\d{2}:\d{2}(:\d{2})?$/.test(String(v ?? "")) ? String(v).slice(0, 5) : null);

// Prazo de entrega padrão das captações: 5 dias úteis depois do último dia (pula fim de semana e feriados nacionais).
const PRAZO_DIAS = 5;
const isoD = (d: Date) => d.toISOString().slice(0, 10);
function pascoa(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, mes - 1, dia));
}
function feriados(y: number) {
  const s = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((x) => `${y}-${x}`));
  const p = pascoa(y);
  for (const n of [-48, -47, -2, 60]) s.add(isoD(new Date(p.getTime() + n * 864e5)));
  return s;
}
function prazoPadrao(base: string, n = PRAZO_DIAS) {
  const t = new Date(base + "T00:00:00Z");
  let k = 0;
  while (k < n) {
    t.setUTCDate(t.getUTCDate() + 1);
    const w = t.getUTCDay();
    if (w && w < 6 && !feriados(t.getUTCFullYear()).has(isoD(t))) k++;
  }
  return isoD(t);
}

// Guarda a foto do Google de quem entrou. Se o e-mail ainda não está na lista de pessoas, liga pelo primeiro nome
// (só quando há exatamente uma pessoa ativa, sem e-mail, com esse nome).
const semAcento = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
// deno-lint-ignore no-explicit-any
async function guardarFoto(db: any, quem: { email: string; nome: string; foto: string }) {
  if (!quem.email) return;
  const { data: ps } = await db.from("pessoas").select("nome,email,foto,ativo");
  const lista = (ps || []) as { nome: string; email: string | null; foto: string | null; ativo: boolean }[];
  const minha = lista.find((p) => (p.email || "").toLowerCase() === quem.email);
  if (minha) {
    if (quem.foto && minha.foto !== quem.foto) await db.from("pessoas").update({ foto: quem.foto }).eq("nome", minha.nome);
    return;
  }
  const primeiro = semAcento((quem.nome || "").split(/\s+/)[0] || "");
  if (!primeiro) return;
  const cand = lista.filter((p) => p.ativo && !p.email && semAcento(p.nome.split(/\s+/)[0]) === primeiro);
  if (cand.length === 1) await db.from("pessoas").update({ email: quem.email, foto: quem.foto || null }).eq("nome", cand[0].nome);
}

function limpar(i: Record<string, unknown>) {
  const titulo = txt(i.titulo, 200);
  const data_inicio = data(i.data_inicio);
  if (!titulo) throw new Error("Dê um nome ao agendamento.");
  if (!data_inicio) throw new Error("Escolha a data.");
  let data_fim = data(i.data_fim);
  if (data_fim && data_fim <= data_inicio) data_fim = null;
  const tipo = TIPOS.includes(String(i.tipo)) ? String(i.tipo) : "captacao";
  const status = STATUS.includes(String(i.status)) ? String(i.status) : "pre_reserva";
  return {
    titulo, tipo, status, data_inicio, data_fim,
    clientes: lista(i.clientes), equipe: lista(i.equipe),
    periodo: lista(i.periodo).filter((p) => PERIODOS.includes(p)),
    hora_inicio: hora(i.hora_inicio), hora_fim: hora(i.hora_fim),
    entrada_real: hora(i.entrada_real), saida_real: hora(i.saida_real),
    local: txt(i.local, 300), objetivo: txt(i.objetivo), relatorio: txt(i.relatorio, 8000),
    deslocamento: txt(i.deslocamento, 100), distancia: txt(i.distancia, 100),
    uniforme: !!i.uniforme,
    prazo_entrega: data(i.prazo_entrega) || (tipo === "captacao" ? prazoPadrao(data_fim || data_inicio) : null),
  };
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" };
  const resp = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return resp({ erro: "Método não permitido" }, 405);
  const quem = await quemE(req.headers.get("x-google-token") || "");
  if (!quem) return resp({ erro: "sem_acesso" }, 401);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return resp({ erro: "Requisição inválida" }, 400); }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const autor = quem.nome || quem.email;

  try {
    if (b.acao === "listar") {
      const itens: unknown[] = [];
      for (let de = 0; ; de += 1000) {  // o PostgREST devolve no máximo 1000 por vez
        const { data: d, error } = await db.from("agenda").select(CAMPOS).is("apagado_em", null)
          .order("data_inicio").order("hora_inicio", { nullsFirst: true }).range(de, de + 999);
        if (error) throw error;
        itens.push(...(d || []));
        if (!d || d.length < 1000) break;
      }
      try { await guardarFoto(db, quem); } catch (_) { /* foto é detalhe: não impede a agenda */ }
      const { data: pessoas } = await db.from("pessoas").select("nome,email,ativo,ordem,foto").order("ordem").order("nome");
      return resp({ itens, pessoas: pessoas || [], eu: quem });
    }
    if (b.acao === "salvar") {
      const dados = limpar(b.item || {});
      const agora = new Date().toISOString();
      if (b.item?.id) {
        const { data: d, error } = await db.from("agenda").update({ ...dados, atualizado_por: autor, atualizado_em: agora })
          .eq("id", String(b.item.id)).is("apagado_em", null).select(CAMPOS).maybeSingle();
        if (error) throw error;
        if (!d) return resp({ erro: "Esse agendamento não existe mais (alguém pode ter excluído)." }, 404);
        return resp({ item: d });
      }
      const { data: d, error } = await db.from("agenda").insert({ ...dados, criado_por: autor, atualizado_por: autor })
        .select(CAMPOS).single();
      if (error) throw error;
      return resp({ item: d });
    }
    if (b.acao === "apagar" || b.acao === "restaurar") {
      const { data: d, error } = await db.from("agenda")
        .update({ apagado_em: b.acao === "apagar" ? new Date().toISOString() : null, atualizado_por: autor, atualizado_em: new Date().toISOString() })
        .eq("id", String(b.id || "")).select("id").maybeSingle();
      if (error) throw error;
      return d ? resp({ ok: true }) : resp({ erro: "Agendamento não encontrado" }, 404);
    }
    return resp({ erro: "Ação inválida" }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message || e);
    return resp({ erro: msg.startsWith("Dê ") || msg.startsWith("Escolha") ? msg : "Não consegui salvar agora. Tente de novo." }, 400);
  }
});
