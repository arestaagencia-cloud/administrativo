-- Financeiro da ArestAgência (substitui o "DashBoard Financeiro" do Notion).
-- Nada aqui é público: RLS ligada e SEM políticas. Só a função "financeiro" (service role) lê e grava,
-- depois de conferir que a pessoa tem a área "financeiro" na tabela acessos.

create table if not exists fin_categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null check (tipo in ('entrada','saida')),
  ativo boolean not null default true,
  notion_id text unique,
  unique (nome, tipo)
);

create table if not exists fin_bancos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true,
  notion_id text unique
);

create table if not exists fin_lancamentos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada','saida')),
  descricao text not null,
  valor numeric(12,2) not null check (valor >= 0),
  data date not null,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),   -- mês do financeiro (no Notion, a relação "Mês")
  status text not null default 'pago' check (status in ('pago','aguardando','futuro')),
  categoria_id uuid references fin_categorias(id),
  banco_id uuid references fin_bancos(id),
  obs text,
  notion_id text unique,
  criado_por text, criado_em timestamptz not null default now(),
  atualizado_por text, atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);
create index if not exists fin_lanc_comp on fin_lancamentos (competencia) where apagado_em is null;
create index if not exists fin_lanc_data on fin_lancamentos (data) where apagado_em is null;

create table if not exists fin_reservas (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  meta numeric(12,2),
  ativo boolean not null default true,
  notion_id text unique
);

create table if not exists fin_reserva_mov (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid not null references fin_reservas(id),
  tipo text not null check (tipo in ('aplicacao','resgate')),
  descricao text,
  valor numeric(12,2) not null check (valor >= 0),
  data date not null,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),
  status text not null default 'pago' check (status in ('pago','aguardando','futuro')),
  notion_id text unique,
  criado_por text, criado_em timestamptz not null default now(),
  atualizado_por text, atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);

-- contas fixas do mês (a lista de checagem que ficava em cada página de mês do Notion)
create table if not exists fin_fixas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  valor numeric(12,2) not null default 0,
  tipo text not null default 'saida' check (tipo in ('entrada','saida')),
  ordem int not null default 100,
  ativo boolean not null default true
);
create table if not exists fin_fixas_mes (
  fixa_id uuid not null references fin_fixas(id) on delete cascade,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),
  feito boolean not null default true,
  lancamento_id uuid references fin_lancamentos(id),
  marcado_por text, marcado_em timestamptz not null default now(),
  primary key (fixa_id, competencia)
);

alter table fin_categorias enable row level security;
alter table fin_bancos enable row level security;
alter table fin_lancamentos enable row level security;
alter table fin_reservas enable row level security;
alter table fin_reserva_mov enable row level security;
alter table fin_fixas enable row level security;
alter table fin_fixas_mes enable row level security;
