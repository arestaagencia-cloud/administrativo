# Administrativo · ArestAgência

Bastidores da área Administrativo do Hub (https://hub.arestagencia.com.br/administrativo/) e o controle de
acesso de todas as áreas. As telas ficam no repositório `hub`; aqui fica o código do Supabase.

- Projeto Supabase: `arestagencia-gestao` (id `oevzlxtyjdqrlvhuysgf`, São Paulo)
- `supabase/migrations/`: estrutura do banco (tabela `acessos`: email, area, nivel ver|editar)
- `supabase/functions/acesso/`: confere o login Google (token do app do Hub + "Chave do Hub" no Drive) e devolve
  as áreas liberadas. Operação = toda a equipe; as outras áreas = linhas da tabela `acessos`.

Dar acesso: `insert into acessos (email, area, nivel) values ('pessoa@gmail.com','financeiro','ver');`
Tirar: `delete from acessos where email = 'pessoa@gmail.com' and area = 'financeiro';` (vale na hora).

**Repositório público:** nunca colocar aqui dados financeiros, de clientes ou da equipe, chaves secretas
ou a chave `service_role`. Só código e estrutura.
