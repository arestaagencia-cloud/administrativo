-- Lançamento de abertura do caixa (página "0. Saldo Inicial" do Notion): entra no saldo em conta,
-- mas não conta como faturamento nem aparece nas categorias.
alter table fin_lancamentos add column if not exists saldo_inicial boolean not null default false;
update fin_lancamentos set saldo_inicial = true where descricao = 'Saldo de Margem Inicial' and data = '2023-07-01';
