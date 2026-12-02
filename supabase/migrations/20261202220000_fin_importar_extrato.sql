-- Importação do extrato pela página do Financeiro.
-- ref_banco: índice único inteiro (o upsert da função precisa dele; nulos continuam permitidos).
drop index if exists fin_lancamentos_ref_banco;
drop index if exists fin_reserva_mov_ref_banco;
create unique index if not exists fin_lancamentos_ref_banco_u on fin_lancamentos(ref_banco);
create unique index if not exists fin_reserva_mov_ref_banco_u on fin_reserva_mov(ref_banco);
-- Regras de categoria do extrato (padrão = expressão regular na descrição do banco, sem diferenciar maiúsculas).
-- As linhas ficam só no banco de dados (têm nomes de pagadores); nunca neste repositório.
create table if not exists fin_regras (
  id uuid primary key default gen_random_uuid(),
  ordem int not null default 100,
  padrao text not null,
  tipo text not null check (tipo in ('entrada','saida')),
  categoria_id uuid not null references fin_categorias(id),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table fin_regras enable row level security;
-- Quem pode importar: linha em acessos com area 'financeiro_importar' e nivel 'editar'.
alter table acessos drop constraint if exists acessos_area_check;
alter table acessos add constraint acessos_area_check check (area in ('operacao','financeiro','administrativo','projetos','financeiro_importar'));
