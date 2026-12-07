create extension if not exists vector;

create table if not exists doc_chunks (
  id        text primary key,
  file      text not null,
  content   text not null,
  embedding vector(512) not null
);

create table if not exists indexed_files (
  file text primary key,
  hash text not null
);

create or replace function match_doc_chunks(query_embedding vector(512), match_count int)
returns table (id text, file text, content text, similarity float)
language sql stable as $$
  select id, file, content, 1 - (embedding <=> query_embedding) as similarity
  from doc_chunks
  order by embedding <=> query_embedding
  limit match_count;
$$;
