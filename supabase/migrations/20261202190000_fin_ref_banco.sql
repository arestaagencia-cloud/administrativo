-- Identificador da transação no extrato do banco: impede importar a mesma linha duas vezes.
alter table fin_lancamentos add column if not exists ref_banco text;
alter table fin_reserva_mov add column if not exists ref_banco text;
create unique index if not exists fin_lancamentos_ref_banco on fin_lancamentos(ref_banco) where ref_banco is not null;
create unique index if not exists fin_reserva_mov_ref_banco on fin_reserva_mov(ref_banco) where ref_banco is not null;
insert into fin_categorias (nome, tipo) values ('Rendimentos','entrada') on conflict (nome, tipo) do nothing;
