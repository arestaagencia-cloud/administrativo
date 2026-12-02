// Função "acesso" (projeto arestagencia-gestao).
// O Hub manda o token Google da pessoa no cabeçalho x-google-token. A função:
//  1. confere que o token é do app do Hub (azp = client id) e não venceu;
//  2. descobre o e-mail pela API do Drive;
//  3. exige acesso à "Chave do Hub" no Drive (porta de entrada do Hub, igual ao HUB de entregas);
//  4. devolve as áreas liberadas: operacao para todos da equipe + o que estiver na tabela "acessos".
// Áreas futuras (financeiro etc.) usam a mesma checagem antes de devolver qualquer dado.
import { createClient } from "jsr:@supabase/supabase-js@2";

const CLIENT_ID = "256356066322-476aa8jqbm3o19838bbuob4njl62cahr.apps.googleusercontent.com";
const CHAVE_HUB = "1jE8Z7Ew4q1O3lwe1vfJJB1acgvKWvNrSUWuV3Gd14KE";
const ORIGENS = [
  "https://hub.arestagencia.com.br",
  "https://entregas.arestagencia.com.br",
  "http://localhost:8811",
];
const AREAS = ["operacao", "financeiro", "administrativo", "projetos"];

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "x-google-token, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function quemE(token: string) {
  // 1. token é do app do Hub?
  const ti = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  if (!ti.ok) return { erro: "token_invalido" as const };
  const info = await ti.json();
  if (info.azp !== CLIENT_ID && info.aud !== CLIENT_ID) return { erro: "token_de_outro_app" as const };
  if (Number(info.expires_in || 0) <= 0) return { erro: "token_vencido" as const };
  const H = { Authorization: `Bearer ${token}` };
  // 2. e-mail da conta
  const ab = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)", { headers: H });
  if (!ab.ok) return { erro: "token_invalido" as const };
  const user = (await ab.json()).user || {};
  const email = String(user.emailAddress || "").toLowerCase();
  if (!email) return { erro: "sem_email" as const };
  // 3. porta de entrada: Chave do Hub
  const ch = await fetch(`https://www.googleapis.com/drive/v3/files/${CHAVE_HUB}?fields=id&supportsAllDrives=true`, { headers: H });
  if (!ch.ok) return { erro: "sem_acesso_hub" as const, email };
  // 4. áreas
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await db.from("acessos").select("area,nivel").eq("email", email);
  if (error) return { erro: "falha_banco" as const, email };
  const areas: Record<string, string> = { operacao: "ver" };
  for (const r of data || []) if (AREAS.includes(r.area)) areas[r.area] = r.nivel;
  return { email, nome: user.displayName || "", areas };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  const token = req.headers.get("x-google-token") || "";
  if (!token) return json(req, { erro: "sem_token" }, 401);
  try {
    const r = await quemE(token);
    if ("erro" in r && r.erro) {
      const st = r.erro === "sem_acesso_hub" ? 403 : r.erro === "falha_banco" ? 500 : 401;
      return json(req, { erro: r.erro }, st);
    }
    return json(req, r);
  } catch (_e) {
    return json(req, { erro: "falha" }, 500);
  }
});
