-- 按实际早读日读取一周的评分，并为同一天的明细提供稳定的分页顺序。
create index review_events_day_idx on public.review_events (owner_id, reviewed_on desc, id desc);

create function public.get_review_insights(p_owner_id text, p_week_start date)
returns jsonb language sql stable security invoker set search_path = '' as $$
    with day_counts as (
        select e.reviewed_on, count(*) as n from public.review_events e
        where e.owner_id = p_owner_id and e.reviewed_on >= p_week_start and e.reviewed_on < p_week_start + 7
        group by e.reviewed_on
    ), improvement as (
        -- 每个记忆项及早读日只有一条真实评分。最新一次成功，且紧邻的前一次为“忘记”。
        select e.item_id, e.sheet_id, e.reviewed_on, e.rating,
               prev.reviewed_on as previous_day, prev.rating as previous_rating
        from public.review_events e
        cross join lateral (
            select a.reviewed_on, a.rating from public.review_events a
            where a.owner_id = e.owner_id and a.item_id = e.item_id and a.reviewed_on < e.reviewed_on
            order by a.reviewed_on desc limit 1
        ) prev
        where e.owner_id = p_owner_id and e.rating in (2, 3, 4) and prev.rating = 1
          and not exists (
              select 1 from public.review_events newer where newer.owner_id = e.owner_id
                  and newer.item_id = e.item_id and newer.reviewed_on > e.reviewed_on
          )
        order by e.reviewed_on desc, e.id desc limit 1
    )
    select jsonb_build_object(
        'weekStart', p_week_start,
        'days', (
            select jsonb_agg(jsonb_build_object('reviewedOn', p_week_start + d, 'count', coalesce(c.n, 0)) order by d)
            from generate_series(0, 6) as days(d)
            left join day_counts c on c.reviewed_on = p_week_start + d
        ),
        'improvement', (
            select jsonb_build_object('itemId', r.item_id, 'description', l.description_snapshot,
                'previous', jsonb_build_object('reviewedOn', r.previous_day, 'rating', r.previous_rating),
                'current', jsonb_build_object('reviewedOn', r.reviewed_on, 'rating', r.rating))
            from improvement r join public.review_sheet_items l
              on l.owner_id = p_owner_id and l.sheet_id = r.sheet_id and l.item_id = r.item_id
        )
    )
    from public.review_profiles p where p.owner_id = (select auth.uid()) and p.owner_id = p_owner_id
        and extract(isodow from p_week_start) = 1;
$$;

create function public.get_review_day_entries(p_owner_id text, p_reviewed_on date, p_before_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
    with page as (
        select e.id, e.item_id, e.reviewed_on, e.rating, l.description_snapshot
        from public.review_events e join public.review_sheet_items l
          on (l.owner_id, l.sheet_id, l.item_id) = (e.owner_id, e.sheet_id, e.item_id)
        where e.owner_id = p_owner_id and e.reviewed_on = p_reviewed_on
          and (p_before_id is null or e.id < p_before_id)
        order by e.id desc limit 31
    ), encoded as (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'itemId', item_id, 'description', description_snapshot,
            'reviewedOn', reviewed_on, 'rating', rating) order by id desc), '[]'::jsonb) as rows
        from page
    )
    -- 多读一条判断能否再翻页。游标取本页最后展示的事件。
    select jsonb_build_object('entries', rows - 30,
        'nextCursor', case when jsonb_array_length(rows) > 30 then rows -> 29 ->> 'id' end)
    from encoded, public.review_profiles p
    where p.owner_id = (select auth.uid()) and p.owner_id = p_owner_id and p_reviewed_on is not null;
$$;

create function public.get_review_item_history(p_owner_id text, p_item_id uuid, p_before_day date default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
    with page as (
        select e.id, e.item_id, e.reviewed_on, e.rating, l.description_snapshot
        from public.review_events e join public.review_sheet_items l
          on (l.owner_id, l.sheet_id, l.item_id) = (e.owner_id, e.sheet_id, e.item_id)
        where e.owner_id = p_owner_id and e.item_id = p_item_id
          and (p_before_day is null or e.reviewed_on < p_before_day)
        order by e.reviewed_on desc limit 31
    ), encoded as (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'itemId', item_id, 'description', description_snapshot,
            'reviewedOn', reviewed_on, 'rating', rating) order by reviewed_on desc), '[]'::jsonb) as rows
        from page
    )
    select jsonb_build_object('entries', rows - 30,
        'nextCursor', case when jsonb_array_length(rows) > 30 then rows -> 29 ->> 'reviewedOn' end)
    from encoded, public.review_items i
    where i.owner_id = (select auth.uid()) and i.owner_id = p_owner_id and i.id = p_item_id;
$$;

revoke all on function public.get_review_insights(text,date), public.get_review_day_entries(text,date,uuid),
    public.get_review_item_history(text,uuid,date) from public, anon, authenticated;
grant execute on function public.get_review_insights(text,date), public.get_review_day_entries(text,date,uuid),
    public.get_review_item_history(text,uuid,date) to authenticated;
