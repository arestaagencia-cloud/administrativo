-- Agenda da Operação Logística (substitui o "Calendário Geral" do Notion).
create table public.agenda (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null check (length(titulo) between 1 and 200),
  tipo          text not null default 'captacao'
                check (tipo in ('captacao','evento_interno','reuniao_online','locacao_estudio','outro')),
  status        text not null default 'pre_reserva'
                check (status in ('pre_reserva','confirmada','realizada','cancelada_com_cobranca','cancelada_sem_cobranca')),
  clientes      text[] not null default '{}',
  data_inicio   date not null,
  data_fim      date,
  hora_inicio   time,
  hora_fim      time,
  periodo       text[] not null default '{}' check (periodo <@ array['manha','tarde','noite']),
  local         text,
  equipe        text[] not null default '{}',
  uniforme      boolean not null default false,
  objetivo      text,
  relatorio     text,
  entrada_real  time,
  saida_real    time,
  deslocamento  text,
  distancia     text,
  prazo_entrega date,
  notion_id     text unique,
  criado_por    text,
  criado_em     timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz not null default now(),
  apagado_em    timestamptz,
  check (data_fim is null or data_fim >= data_inicio)
);
create index agenda_data on public.agenda (data_inicio) where apagado_em is null;

create table public.pessoas (
  nome   text primary key,
  email  text,
  ativo  boolean not null default true,
  ordem  int not null default 100
);

alter table public.agenda enable row level security;
alter table public.pessoas enable row level security;
revoke all on public.agenda, public.pessoas from anon, authenticated;

insert into public.pessoas (nome, email, ativo, ordem) values
  ('Amon', 'aresta.amon@gmail.com', true, 1),
  ('Kayky', 'kaykymirandagomes@gmail.com', true, 2),
  ('Jefferson', null, true, 3),
  ('Júlia', null, true, 4),
  ('Maria Cecília', null, false, 50);
