-- 档案绑定由管理端按 CloudBase 应用用户 UID 建立。客户端只读自己的绑定。
create table public.review_profiles (
    owner_id text primary key,
    kind text not null unique check (kind in ('family', 'test'))
);

create table public.review_items (
    id uuid primary key default gen_random_uuid(),
    owner_id text not null default auth.uid() references public.review_profiles (owner_id),
    description text not null check (description ~ '[^[:space:]]'),
    created_at timestamptz not null default now(),
    due_on date not null default ((now() at time zone 'Asia/Shanghai')::date + 1),
    fsrs_state jsonb check (jsonb_typeof(fsrs_state) = 'object'),
    fsrs_due_at timestamptz,
    revision bigint not null default 0 check (revision >= 0),
    unique (owner_id, id)
);

-- 纸面应复习日与 FSRS 到期时刻分别保存。相同到期日用稳定 ID 排序。
create index review_items_due_idx on public.review_items (owner_id, due_on, id);

create table public.review_sheets (
    id uuid primary key default gen_random_uuid(),
    owner_id text not null default auth.uid() references public.review_profiles (owner_id),
    target_date date not null,
    created_at timestamptz not null default now(),
    layout_version integer not null default 1 check (layout_version > 0),
    unique (owner_id, id)
);

-- 同一张纸单上题号和记忆项各只出现一次。跨页的描述可占用连续多页。
create table public.review_sheet_items (
    owner_id text not null default auth.uid(),
    sheet_id uuid not null,
    item_id uuid not null,
    position integer not null check (position > 0),
    description_snapshot text not null check (description_snapshot ~ '[^[:space:]]'),
    first_page integer,
    last_page integer,
    primary key (owner_id, sheet_id, position),
    unique (owner_id, sheet_id, item_id),
    foreign key (owner_id, sheet_id) references public.review_sheets (owner_id, id),
    foreign key (owner_id, item_id) references public.review_items (owner_id, id),
    check (
        (first_page is null and last_page is null) or
        (first_page is not null and last_page is not null and first_page > 0 and last_page >= first_page)
    )
);

-- 一条历史对应一项真实的纸面评分。北京时间的复习日期由实际复习时间产生。
create table public.review_events (
    id uuid primary key default gen_random_uuid(),
    owner_id text not null default auth.uid(),
    sheet_id uuid not null,
    item_id uuid not null,
    rating smallint not null check (rating between 1 and 4),
    reviewed_at timestamptz not null,
    reviewed_on date generated always as ((reviewed_at at time zone 'Asia/Shanghai')::date) stored,
    recorded_at timestamptz not null default now(),
    foreign key (owner_id, sheet_id, item_id)
        references public.review_sheet_items (owner_id, sheet_id, item_id),
    unique (owner_id, sheet_id, item_id),
    -- 唯一索引也支持读取一个记忆项按早读日期排列的完整历史。
    unique (owner_id, item_id, reviewed_on)
);

-- 清除托管环境可能预置的表权限，再按本阶段实际开放的操作授权。
revoke all privileges on public.review_profiles, public.review_items, public.review_sheets,
    public.review_sheet_items, public.review_events from public, anon, authenticated;

alter table public.review_profiles enable row level security;
alter table public.review_items enable row level security;
alter table public.review_sheets enable row level security;
alter table public.review_sheet_items enable row level security;
alter table public.review_events enable row level security;

create policy review_profiles_read_own on public.review_profiles for select to authenticated
    using (owner_id = (select auth.uid()));
create policy review_items_read_own on public.review_items for select to authenticated
    using (owner_id = (select auth.uid()));
create policy review_sheets_read_own on public.review_sheets for select to authenticated
    using (owner_id = (select auth.uid()));
create policy review_sheet_items_read_own on public.review_sheet_items for select to authenticated
    using (owner_id = (select auth.uid()));
create policy review_events_read_own on public.review_events for select to authenticated
    using (owner_id = (select auth.uid()));

grant select on public.review_profiles, public.review_items, public.review_sheets,
    public.review_sheet_items, public.review_events to authenticated;

-- 普通账号只可写自己条目的描述。首次到期日与所有者由数据库填写。
-- 原单及评分历史的事务写入口分别在生成复习单、回录评分阶段添加。
create policy review_items_create_own on public.review_items for insert to authenticated
    with check (owner_id = (select auth.uid()));
create policy review_items_edit_own on public.review_items for update to authenticated
    using (owner_id = (select auth.uid()))
    with check (owner_id = (select auth.uid()));
grant insert (description), update (description) on public.review_items to authenticated;

create function public.current_review_profile()
returns table (owner_id text, kind text)
language sql stable security invoker
set search_path = ''
as $$
    select profile.owner_id, profile.kind
    from public.review_profiles as profile
    where profile.owner_id = (select auth.uid());
$$;

revoke all privileges on function public.current_review_profile() from public, anon, authenticated;
grant execute on function public.current_review_profile() to authenticated;
