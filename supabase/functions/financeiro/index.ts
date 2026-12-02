// Financeiro da ArestAgência (hub.arestagencia.com.br/financeiro/). Substitui o "DashBoard Financeiro" do Notion.
// Acesso: login Google do Hub + "Chave do Hub" + linha na tabela acessos com area = 'financeiro'.
// nivel 'ver' só lê; 'editar' também grava. Nada do financeiro fica no HTML nem nos repositórios.
// POST { acao: "listar" } -> tudo que a página precisa (categorias, bancos, lançamentos, reservas, contas fixas)
// POST { acao: "salvar_lanc", item } | { acao: "apagar_lanc", id } | { acao: "restaurar_lanc", id }
// POST { acao: "salvar_mov", item } | { acao: "apagar_mov", id }
// POST { acao: "importar_previa", linhas } | { acao: "importar", linhas, escolhas }: extrato CSV do Nubank (só quem tem
//   area 'financeiro_importar' em acessos). As regras de categoria ficam na tabela privada fin_regras (nunca no código).
// POST { acao: "salvar_categoria", item } | { acao: "salvar_fixa", item } | { acao: "marcar_fixa", fixa_id, competencia, feito }
import { createClient } from "jsr:@supabase/supabase-js@2";

const CLIENT_ID = "256356066322-476aa8jqbm3o19838bbuob4njl62cahr.apps.googleusercontent.com";
const CHAVE_HUB = "1jE8Z7Ew4q1O3lwe1vfJJB1acgvKWvNrSUWuV3Gd14KE";
const ORIGENS = ["https://hub.arestagencia.com.br", "http://localhost:8813"];
const STATUS = ["pago", "aguardando", "futuro"];
const L_CAMPOS = "id,tipo,descricao,valor,data,competencia,status,categoria_id,banco_id,obs,saldo_inicial";

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "x-google-token, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// deno-lint-ignore no-explicit-any
async function quemE(token: string, db: any) {
  if (!token || token.length > 4096) return null;
  const ti = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  if (!ti.ok) return null;
  const info = await ti.json();
  if (info.azp !== CLIENT_ID && info.aud !== CLIENT_ID) return null;
  if (Number(info.expires_in || 0) <= 0) return null;
  const H = { Authorization: `Bearer ${token}` };
  const ab = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)", { headers: H });
  if (!ab.ok) return null;
  const u = (await ab.json()).user || {};
  const email = String(u.emailAddress || "").toLowerCase();
  if (!email) return null;
  const ch = await fetch(`https://www.googleapis.com/drive/v3/files/${CHAVE_HUB}?fields=id&supportsAllDrives=true`, { headers: H });
  if (!ch.ok) return null;
  const { data } = await db.from("acessos").select("nivel").eq("email", email).eq("area", "financeiro").maybeSingle();
  if (!data) return { email, nome: u.displayName || "", nivel: null };
  return { email, nome: u.displayName || "", nivel: data.nivel as string };
}

// ---------- importação do extrato (Nubank: Data, Valor, Identificador, Descrição) ----------
type Linha = { data: string; valor: number; id: string; descricao: string };
// descrição curta: sem CPF/CNPJ, banco, agência e conta
function curta(d: string) {
  return d.replace(/ - (•|\d{2}\.\d{3}|[0-9.]{8,}).*$/, "")
    .replace("Transferência enviada pelo Pix - ", "Pix - ").replace("Transferência recebida pelo Pix - ", "Pix recebido - ")
    .replace("Transferência Recebida - ", "Pix recebido - ").replace("Reembolso recebido pelo Pix - ", "Reembolso Pix - ").trim().slice(0, 300);
}
const chave = (d: string) => curta(d).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ");
function linhasOk(v: unknown): Linha[] {
  if (!Array.isArray(v) || !v.length) throw new Error("!O arquivo não tem lançamentos.");
  if (v.length > 3000) throw new Error("!Arquivo grande demais (máximo 3.000 linhas).");
  return v.map((x: any, i: number) => {
    const data = dataOk(x?.data), valor = Math.round(Number(x?.valor) * 100) / 100, id = String(x?.id ?? "").trim(), descricao = String(x?.descricao ?? "").trim();
    if (!data || !Number.isFinite(valor) || !valor || Math.abs(valor) >= 1e9 || !/^[\w-]{6,80}$/.test(id) || !descricao)
      throw new Error(`!A linha ${i + 2} do arquivo não está no formato do extrato do Nubank.`);
    return { data, valor, id, descricao: descricao.slice(0, 500) };
  });
}
// deno-lint-ignore no-explicit-any
async function classificar(db: any, linhas: Linha[]) {
  const refs = linhas.map((l) => "nubank:" + l.id);
  const ja = new Set<string>();
  for (let i = 0; i < refs.length; i += 300) {
    const pedaco = refs.slice(i, i + 300);
    const [a, b] = await Promise.all([
      db.from("fin_lancamentos").select("ref_banco").in("ref_banco", pedaco.flatMap((r) => [r, r + ":rend"])),
      db.from("fin_reserva_mov").select("ref_banco").in("ref_banco", pedaco),
    ]);
    for (const x of [...(a.data || []), ...(b.data || [])]) ja.add(String(x.ref_banco).replace(/:rend$/, ""));
  }
  const [cats, regras, hist, movs] = await Promise.all([
    db.from("fin_categorias").select("id,nome,tipo").then((r: any) => r.data || []),
    db.from("fin_regras").select("padrao,tipo,categoria_id").eq("ativo", true).order("ordem").then((r: any) => r.data || []),
    todos(() => db.from("fin_lancamentos").select("descricao,tipo,categoria_id").is("apagado_em", null).not("categoria_id", "is", null)),
    db.from("fin_reserva_mov").select("tipo,reserva_id").eq("ajuste", false).is("apagado_em", null).order("data", { ascending: false }).limit(50).then((r: any) => r.data || []),
  ]);
  const duvida = (t: string) => cats.find((c: any) => c.tipo === t && /em d[uú]vida/i.test(c.nome))?.id || null;
  const naoConta = new Set(cats.filter((c: any) => /em d[uú]vida/i.test(c.nome)).map((c: any) => c.id));
  const contagem = new Map<string, Map<string, number>>();
  for (const h of hist as any[]) {
    if (naoConta.has(h.categoria_id)) continue;
    const k = h.tipo + "|" + chave(h.descricao || ""), m = contagem.get(k) || new Map();
    m.set(h.categoria_id, (m.get(h.categoria_id) || 0) + 1); contagem.set(k, m);
  }
  const reservaPadrao = (t: string) => movs.find((m: any) => m.tipo === t)?.reserva_id || null;
  return linhas.map((l) => {
    const ref = "nubank:" + l.id, valor = Math.abs(l.valor), base = { ref, id: l.id, data: l.data, valor, ja: ja.has(ref) };
    if (/\bRDB\b/i.test(l.descricao) && /^(aplica|resgate)/i.test(l.descricao)) {
      const tipo = l.valor < 0 ? "aplicacao" : "resgate";
      return { ...base, kind: "mov", tipo, descricao: l.descricao.slice(0, 300), reserva_id: reservaPadrao(tipo), como: "caixinha" };
    }
    const tipo = l.valor > 0 ? "entrada" : "saida";
    let categoria_id: string | null = null, como = "duvida";
    for (const r of regras as any[]) {
      if (r.tipo !== tipo) continue;
      try { if (new RegExp(r.padrao, "i").test(l.descricao)) { categoria_id = r.categoria_id; como = "regra"; break; } } catch { /* regra inválida */ }
    }
    if (!categoria_id) {
      const k = chave(l.descricao);  // só compara quando há um nome (descrição genérica como "Transferência enviada pelo Pix" não serve)
      const m = k.includes(" - ") ? contagem.get(tipo + "|" + k) : undefined;
      if (m) { categoria_id = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; como = "historico"; }
    }
    if (!categoria_id) categoria_id = duvida(tipo);
    return { ...base, kind: "lanc", tipo, descricao: curta(l.descricao), categoria_id, como };
  });
}

const txt = (v: unknown, max = 500) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const dataOk = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const compOk = (v: unknown) => (/^\d{4}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const valorOk = (v: unknown) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) && n >= 0 && n < 1e9 ? n : null; };
const uuid = (v: unknown) => (/^[0-9a-f-]{36}$/i.test(String(v ?? "")) ? String(v) : null);

// deno-lint-ignore no-explicit-any
async function todos(q: () => any) {  // o PostgREST devolve no máximo 1000 por vez
  const out: unknown[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await q().range(de, de + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" };
  const resp = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return resp({ erro: "Método não permitido" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const quem = await quemE(req.headers.get("x-google-token") || "", db);
  if (!quem) return resp({ erro: "sem_login" }, 401);
  if (!quem.nivel) return resp({ erro: "sem_acesso" }, 403);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return resp({ erro: "Requisição inválida" }, 400); }
  const autor = quem.nome || quem.email, agora = () => new Date().toISOString();
  const podeEditar = quem.nivel === "editar";

  try {
    if (b.acao === "listar") {
      const [categorias, bancos, reservas, fixas, fixas_mes, lancamentos, movs, config] = await Promise.all([
        db.from("fin_categorias").select("id,nome,tipo,ativo").order("nome").then((r: any) => r.data || []),
        db.from("fin_bancos").select("id,nome,ativo").order("nome").then((r: any) => r.data || []),
        db.from("fin_reservas").select("id,nome,meta,ativo").order("nome").then((r: any) => r.data || []),
        db.from("fin_fixas").select("id,nome,valor,tipo,ordem,ativo").order("ordem").then((r: any) => r.data || []),
        todos(() => db.from("fin_fixas_mes").select("fixa_id,competencia,feito,lancamento_id")),
        todos(() => db.from("fin_lancamentos").select(L_CAMPOS).is("apagado_em", null).order("data", { ascending: false }).order("id")),
        todos(() => db.from("fin_reserva_mov").select("id,reserva_id,tipo,descricao,valor,data,competencia,status,ajuste").is("apagado_em", null).order("data", { ascending: false })),
        db.from("fin_config").select("chave,valor").then((r: any) => Object.fromEntries((r.data || []).map((x: any) => [x.chave, x.valor]))),
      ]);
      const { data: pi } = await db.from("acessos").select("nivel").eq("email", quem.email).eq("area", "financeiro_importar").maybeSingle();
      return resp({ eu: { email: quem.email, nome: quem.nome, nivel: quem.nivel, importa: pi?.nivel === "editar" }, categorias, bancos, reservas, fixas, fixas_mes, lancamentos, movs, config });
    }

    if (!podeEditar) return resp({ erro: "Você só tem acesso para ver o financeiro." }, 403);

    if (b.acao === "importar_previa" || b.acao === "importar") {
      const { data: pi } = await db.from("acessos").select("nivel").eq("email", quem.email).eq("area", "financeiro_importar").maybeSingle();
      if (pi?.nivel !== "editar") return resp({ erro: "Só quem cuida do financeiro pode importar extratos." }, 403);
      const itens = await classificar(db, linhasOk(b.linhas));
      if (b.acao === "importar_previa") return resp({ itens });
      const esc = (b.escolhas && typeof b.escolhas === "object") ? b.escolhas : {};
      const cats = new Map(((await db.from("fin_categorias").select("id,tipo")).data || []).map((c: any) => [c.id, c.tipo]));
      const res = new Set(((await db.from("fin_reservas").select("id")).data || []).map((r: any) => r.id));
      const rend = ((await db.from("fin_categorias").select("id").eq("tipo", "entrada").eq("nome", "Rendimentos").maybeSingle()).data || {}).id || null;
      const banco = ((await db.from("fin_bancos").select("id").eq("nome", "NuBank").maybeSingle()).data || {}).id || null;
      const quemGrava = { criado_por: autor + " (extrato)", atualizado_por: autor + " (extrato)" };
      const L: any[] = [], M: any[] = [];
      for (const it of itens as any[]) {
        if (it.ja) continue;
        const e = esc[it.ref] || {}, comp = it.data.slice(0, 7);
        if (it.kind === "mov") {
          const reserva_id = uuid(e.reserva_id) && res.has(e.reserva_id) ? e.reserva_id : it.reserva_id;
          if (!reserva_id) throw new Error(`!Escolha a caixinha do lançamento de ${it.data.split("-").reverse().join("/")}.`);
          const r = it.tipo === "resgate" ? Math.min(valorOk(e.rendimento) || 0, it.valor) : 0;
          M.push({ reserva_id, tipo: it.tipo, descricao: it.descricao, valor: Math.round((it.valor - r) * 100) / 100, data: it.data, competencia: comp, status: "pago", ref_banco: it.ref, ...quemGrava });
          if (r > 0) L.push({ tipo: "entrada", descricao: "Rendimentos da caixinha", valor: r, data: it.data, competencia: comp, status: "pago", categoria_id: rend, banco_id: banco, ref_banco: it.ref + ":rend", ...quemGrava });
        } else {
          const c = uuid(e.categoria_id) && cats.get(e.categoria_id) === it.tipo ? e.categoria_id : it.categoria_id;
          L.push({ tipo: it.tipo, descricao: it.descricao, valor: it.valor, data: it.data, competencia: comp, status: "pago", categoria_id: c, banco_id: banco, ref_banco: it.ref, ...quemGrava });
        }
      }
      let nl = 0, nm = 0;
      if (L.length) { const { data: d, error } = await db.from("fin_lancamentos").upsert(L, { onConflict: "ref_banco", ignoreDuplicates: true }).select("id"); if (error) throw error; nl = (d || []).length; }
      if (M.length) { const { data: d, error } = await db.from("fin_reserva_mov").upsert(M, { onConflict: "ref_banco", ignoreDuplicates: true }).select("id"); if (error) throw error; nm = (d || []).length; }
      return resp({ ok: true, lancamentos: nl, movimentacoes: nm, ignorados: (itens as any[]).filter((i) => i.ja).length });
    }

    if (b.acao === "salvar_lanc") {
      const i = b.item || {};
      const tipo = i.tipo === "entrada" ? "entrada" : i.tipo === "saida" ? "saida" : null;
      const descricao = txt(i.descricao, 300), valor = valorOk(i.valor), data = dataOk(i.data);
      if (!tipo) throw new Error("!Escolha se é entrada ou saída.");
      if (!descricao) throw new Error("!Escreva uma descrição.");
      if (valor === null) throw new Error("!Valor inválido.");
      if (!data) throw new Error("!Escolha a data.");
      const dados = {
        tipo, descricao, valor, data, competencia: compOk(i.competencia) || data.slice(0, 7),
        status: STATUS.includes(i.status) ? i.status : "pago",
        categoria_id: uuid(i.categoria_id), banco_id: uuid(i.banco_id), obs: txt(i.obs, 2000),
      };
      if (i.id) {
        const { data: d, error } = await db.from("fin_lancamentos").update({ ...dados, atualizado_por: autor, atualizado_em: agora() })
          .eq("id", String(i.id)).is("apagado_em", null).select(L_CAMPOS).maybeSingle();
        if (error) throw error;
        if (!d) return resp({ erro: "Esse lançamento não existe mais." }, 404);
        return resp({ item: d });
      }
      return resp({ erro: "Lançamentos novos entram só pelo extrato do banco." }, 400);
    }
    if (b.acao === "apagar_lanc" || b.acao === "restaurar_lanc") {
      const { data: d, error } = await db.from("fin_lancamentos")
        .update({ apagado_em: b.acao === "apagar_lanc" ? agora() : null, atualizado_por: autor, atualizado_em: agora() })
        .eq("id", String(b.id || "")).select(L_CAMPOS).maybeSingle();
      if (error) throw error;
      return d ? resp({ ok: true, item: d }) : resp({ erro: "Lançamento não encontrado" }, 404);
    }

    if (b.acao === "salvar_mov") {
      const i = b.item || {};
      const tipo = i.tipo === "resgate" ? "resgate" : "aplicacao", valor = valorOk(i.valor), data = dataOk(i.data), reserva_id = uuid(i.reserva_id);
      if (!reserva_id) throw new Error("!Escolha a reserva.");
      if (valor === null) throw new Error("!Valor inválido.");
      if (!data) throw new Error("!Escolha a data.");
      const dados = { reserva_id, tipo, valor, data, descricao: txt(i.descricao, 300), competencia: compOk(i.competencia) || data.slice(0, 7),
        status: STATUS.includes(i.status) ? i.status : "pago" };
      const q = i.id
        ? db.from("fin_reserva_mov").update({ ...dados, atualizado_por: autor, atualizado_em: agora() }).eq("id", String(i.id)).is("apagado_em", null)
        : db.from("fin_reserva_mov").insert({ ...dados, criado_por: autor, atualizado_por: autor });
      const { data: d, error } = await q.select("id,reserva_id,tipo,descricao,valor,data,competencia,status,ajuste").maybeSingle();
      if (error) throw error;
      return d ? resp({ item: d }) : resp({ erro: "Movimentação não encontrada" }, 404);
    }
    if (b.acao === "apagar_mov") {
      const { data: d, error } = await db.from("fin_reserva_mov").update({ apagado_em: agora(), atualizado_por: autor })
        .eq("id", String(b.id || "")).select("id").maybeSingle();
      if (error) throw error;
      return d ? resp({ ok: true }) : resp({ erro: "Movimentação não encontrada" }, 404);
    }

    if (b.acao === "salvar_categoria") {
      const i = b.item || {}, nome = txt(i.nome, 80), tipo = i.tipo === "entrada" ? "entrada" : "saida";
      if (!nome) throw new Error("!Dê um nome à categoria.");
      const dados = { nome, tipo, ativo: i.ativo !== false };
      const q = i.id ? db.from("fin_categorias").update(dados).eq("id", String(i.id)) : db.from("fin_categorias").insert(dados);
      const { data: d, error } = await q.select("id,nome,tipo,ativo").maybeSingle();
      if (error) throw new Error(error.code === "23505" ? "!Já existe uma categoria com esse nome." : error.message);
      return resp({ item: d });
    }
    if (b.acao === "salvar_fixa") {
      const i = b.item || {}, nome = txt(i.nome, 120), valor = valorOk(i.valor);
      if (!nome) throw new Error("!Dê um nome à conta fixa.");
      if (valor === null) throw new Error("!Valor inválido.");
      const dados = { nome, valor, tipo: i.tipo === "entrada" ? "entrada" : "saida", ativo: i.ativo !== false, ordem: Number.isFinite(+i.ordem) ? +i.ordem : 100 };
      const q = i.id ? db.from("fin_fixas").update(dados).eq("id", String(i.id)) : db.from("fin_fixas").insert(dados);
      const { data: d, error } = await q.select("id,nome,valor,tipo,ordem,ativo").maybeSingle();
      if (error) throw error;
      return resp({ item: d });
    }
    if (b.acao === "marcar_fixa") {
      const fixa_id = uuid(b.fixa_id), competencia = compOk(b.competencia);
      if (!fixa_id || !competencia) throw new Error("!Pedido inválido.");
      if (b.feito) {
        const { error } = await db.from("fin_fixas_mes").upsert({ fixa_id, competencia, feito: true, lancamento_id: uuid(b.lancamento_id), marcado_por: autor, marcado_em: agora() });
        if (error) throw error;
      } else {
        const { error } = await db.from("fin_fixas_mes").delete().eq("fixa_id", fixa_id).eq("competencia", competencia);
        if (error) throw error;
      }
      return resp({ ok: true });
    }
    return resp({ erro: "Ação inválida" }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message || e);
    return resp({ erro: msg.startsWith("!") ? msg.slice(1) : "Não consegui salvar agora. Tente de novo." }, 400);
  }
});
