-- Ajustes gerais do financeiro. saldo_abertura = saldo real da conta no fim de uma competência
-- ({"competencia":"AAAA-MM","valor":N}); o saldo em conta só é calculado a partir dele. O valor fica só no banco.
create table if not exists fin_config (chave text primary key, valor jsonb not null, atualizado_em timestamptz default now());
alter table fin_config enable row level security;
