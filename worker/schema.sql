-- Pulse's database (Cloudflare D1). Safe to run again: nothing is changed if it is already there.
create table if not exists crm_doc (id integer primary key, version integer not null default 0, state text not null, updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
create table if not exists crm_backup (id text primary key, at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), clients integer not null, data text not null);
create table if not exists crm_file (id text primary key, project text not null, name text not null, type text not null, data text not null, at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
