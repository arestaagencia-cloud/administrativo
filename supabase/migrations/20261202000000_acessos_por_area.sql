-- Quem acessa cada área do Hub (hub.arestagencia.com.br).
-- Operação: qualquer conta que abre a "Chave do Hub" no Drive (não precisa estar aqui).
-- Financeiro, Administrativo, Projetos: só quem tiver linha nesta tabela.
create table public.acessos (
  email       text not null check (email = lower(email)),
  area        text not null check (area in ('operacao','financeiro','administrativo','projetos')),
  nivel       text not null default 'ver' check (nivel in ('ver','editar')),
  criado_em   timestamptz not null default now(),
  observacao  text,
  primary key (email, area)
);
comment on table public.acessos is 'Permissões por área do Hub. Lida só pelas funções (service role); sem acesso público.';

-- RLS ligada e nenhuma política: chave pública (anon) não lê nem escreve nada.
alter table public.acessos enable row level security;
revoke all on public.acessos from anon, authenticated;

insert into public.acessos (email, area, nivel, observacao) values
  ('aresta.amon@gmail.com','operacao','editar','Amon: acesso a tudo'),
  ('aresta.amon@gmail.com','financeiro','editar','Amon: acesso a tudo'),
  ('aresta.amon@gmail.com','administrativo','editar','Amon: acesso a tudo'),
  ('aresta.amon@gmail.com','projetos','editar','Amon: acesso a tudo');
