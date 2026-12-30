# Kino

Filmdaten und Schema für die Supabase-Tabelle `public.movies`.

## Tabellen-Schema: `public.movies`

```sql
create table public.movies (
  id bigserial not null,
  title text not null,
  director text null,
  year integer null,
  genre text null,
  rating numeric(3, 1) null,
  link text null,
  constraint movies_pkey primary key (id)
) TABLESPACE pg_default;
```

## Verwendung

Inhalt von [movies.sql](./movies.sql) im Supabase SQL Editor ausführen, um die Filme einzufügen.
