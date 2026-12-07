create table if not exists knowledge_gaps (
  id           bigserial primary key,
  source       text not null,
  ticket_id    text not null,
  category     text,
  question     text not null,
  missing_info text,
  created_at   timestamptz not null default now()
);

create or replace view knowledge_gaps_by_category as
select category, count(*) as questions, max(created_at) as last_seen
from knowledge_gaps
group by category
order by questions desc;
