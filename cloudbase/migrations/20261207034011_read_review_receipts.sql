-- 首页按档案读取两天的原单及最近一次回录。两种查询均可直接定位到对应日期或首行。
create index review_sheets_journal_idx on public.review_sheets (owner_id, target_date, created_at desc, id desc);
create index review_events_recorded_idx on public.review_events (owner_id, recorded_at desc, id desc);

create function public.get_sheet_receipt(p_owner_id text, p_sheet_id uuid, p_reviewed_on date)
returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
        'id', s.id, 'targetDate', s.target_date, 'createdAt', s.created_at, 'reviewedOn', p_reviewed_on,
        'total', progress.total, 'recorded', progress.recorded, 'firstPending', progress.first_pending
    )
    from public.review_sheets s
    cross join lateral (
        select count(*) as total, count(e.id) as recorded,
            min(l.position) filter (where e.id is null) as first_pending
        from public.review_sheet_items l
        -- 与 get_sheet_ratings 相同：已关联的评分优先；否则查同项在所选实际复习日的评分。
        left join public.review_events e on e.owner_id = l.owner_id and e.item_id = l.item_id
            and e.id = coalesce(l.review_event_id, (
                select d.id from public.review_events d where d.owner_id = l.owner_id
                    and d.item_id = l.item_id and d.reviewed_on = p_reviewed_on
            ))
        where l.owner_id = s.owner_id and l.sheet_id = s.id
    ) progress
    where s.owner_id = (select auth.uid()) and s.owner_id = p_owner_id and s.id = p_sheet_id
      and p_reviewed_on is not null;
$$;

create function public.get_review_journal(p_owner_id text, p_today date, p_tomorrow date)
returns jsonb language sql stable security invoker set search_path = '' as $$
    with days as (
        select s.target_date, jsonb_agg(
            public.get_sheet_receipt(s.owner_id, s.id, s.target_date) order by s.created_at desc, s.id desc
        ) as sheets
        from public.review_sheets s
        where s.owner_id = p_owner_id and s.target_date in (p_today, p_tomorrow)
        group by s.target_date
    ), latest as (
        select e.sheet_id, e.reviewed_on from public.review_events e
        where e.owner_id = p_owner_id order by e.recorded_at desc, e.id desc limit 1
    )
    select jsonb_build_object(
        'today', coalesce((select sheets from days where target_date = p_today), '[]'::jsonb),
        'tomorrow', coalesce((select sheets from days where target_date = p_tomorrow), '[]'::jsonb),
        'hasItems', exists(select 1 from public.review_items i where i.owner_id = p_owner_id),
        'recent', (select public.get_sheet_receipt(p_owner_id, sheet_id, reviewed_on) from latest)
    )
    from public.review_profiles p
    where p.owner_id = (select auth.uid()) and p.owner_id = p_owner_id and p_tomorrow = p_today + 1;
$$;

revoke all on function public.get_sheet_receipt(text, uuid, date), public.get_review_journal(text, date, date)
    from public, anon, authenticated;
grant execute on function public.get_sheet_receipt(text, uuid, date), public.get_review_journal(text, date, date)
    to authenticated;
