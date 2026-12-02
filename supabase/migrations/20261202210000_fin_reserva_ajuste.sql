-- Ajuste de conferência: corrige o saldo da reserva, mas não é dinheiro que entrou ou saiu da conta.
alter table fin_reserva_mov add column if not exists ajuste boolean not null default false;
