-- Go Trade V2: per-user persistence with Row Level Security.
-- Apply this migration in the Supabase project before wiring the client data layer.
begin;

create table if not exists public.go_trade_user_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  setting_key text not null,
  setting_value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, setting_key),
  constraint go_trade_user_settings_key_length check (char_length(setting_key) between 1 and 80)
);

create table if not exists public.go_trade_strategies (
  user_id uuid not null references auth.users(id) on delete cascade,
  strategy_id text not null,
  strategy jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, strategy_id),
  constraint go_trade_strategies_id_length check (char_length(strategy_id) between 1 and 120),
  constraint go_trade_strategies_object check (jsonb_typeof(strategy) = 'object')
);

create table if not exists public.go_trade_strategy_performance (
  user_id uuid not null references auth.users(id) on delete cascade,
  account_type text not null check (account_type in ('demo', 'real')),
  strategy_id text not null,
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  neutral integer not null default 0 check (neutral >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, account_type, strategy_id)
);

create table if not exists public.go_trade_trade_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  trade_id bigint not null,
  traded_at_ms bigint not null,
  contract_type text not null check (contract_type in ('CALL', 'PUT', 'DIGITEVEN', 'DIGITODD', 'DIGITMATCH', 'DIGITDIFF')),
  stake numeric(20, 8) not null check (stake >= 0),
  profit numeric(20, 8) not null,
  mode text not null default 'robot' check (mode in ('robot', 'ai', 'manual')),
  account_type text not null check (account_type in ('demo', 'real')),
  currency text not null,
  market_symbol text not null,
  strategy_id text,
  created_at timestamptz not null default now(),
  primary key (user_id, trade_id, account_type, mode)
);

create index if not exists go_trade_history_user_time_idx
  on public.go_trade_trade_history (user_id, traded_at_ms desc);
create index if not exists go_trade_history_user_account_idx
  on public.go_trade_trade_history (user_id, account_type, traded_at_ms desc);

alter table public.go_trade_user_settings enable row level security;
alter table public.go_trade_strategies enable row level security;
alter table public.go_trade_strategy_performance enable row level security;
alter table public.go_trade_trade_history enable row level security;

drop policy if exists "Users manage their own Go Trade settings" on public.go_trade_user_settings;
create policy "Users manage their own Go Trade settings"
  on public.go_trade_user_settings for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own Go Trade strategies" on public.go_trade_strategies;
create policy "Users manage their own Go Trade strategies"
  on public.go_trade_strategies for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own Go Trade strategy performance" on public.go_trade_strategy_performance;
create policy "Users manage their own Go Trade strategy performance"
  on public.go_trade_strategy_performance for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own Go Trade history" on public.go_trade_trade_history;
create policy "Users manage their own Go Trade history"
  on public.go_trade_trade_history for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.go_trade_user_settings to authenticated;
grant select, insert, update, delete on public.go_trade_strategies to authenticated;
grant select, insert, update, delete on public.go_trade_strategy_performance to authenticated;
grant select, insert, update, delete on public.go_trade_trade_history to authenticated;

commit;
