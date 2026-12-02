-- true = o Notion não tinha tipo (Ordem) e o tipo foi deduzido na importação (382 registros, marcados por notion_id).
alter table public.agenda add column if not exists tipo_inferido boolean not null default false;
-- Reclassificação aplicada em 02/12/2026, só nos deduzidos:
-- update agenda set tipo='reuniao_online' where tipo_inferido and tipo='captacao' and titulo ~* '(reuni[aã]o|reunir|follow ?up|\mcall\M|alinhamento|briefing)';
-- update agenda set tipo='evento_interno' where tipo_inferido and tipo='captacao' and titulo !~* 'capta' and titulo ~* '(pagamento|detran|matr[ií]cula|terapia|...|in[ií]cio do tr[aá]fego)';
