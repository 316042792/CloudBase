-- 同一早读的两份纸单可以指向同一条真实评分。保存关联后，晚录也能从任一原单重开。
alter table public.review_sheet_items add column review_event_id uuid
    references public.review_events(id) on delete set null;
update public.review_sheet_items l set review_event_id = e.id
from public.review_events e
where (l.owner_id, l.sheet_id, l.item_id) = (e.owner_id, e.sheet_id, e.item_id);

create function public.review_event_json(e public.review_events)
returns jsonb language sql stable strict security invoker set search_path = '' as $$
    select jsonb_build_object('id', e.id, 'itemId', e.item_id, 'sheetId', e.sheet_id,
        'rating', e.rating, 'reviewedAt', e.reviewed_at, 'reviewedOn', e.reviewed_on,
        'recordedAt', e.recorded_at);
$$;

create function public.get_sheet_ratings(
    p_owner_id text, p_sheet_id uuid, p_reviewed_on date, p_positions integer[]
) returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object('sheetId', s.id, 'entries', (
        select coalesce(jsonb_agg(jsonb_build_object('position', l.position, 'itemId', l.item_id,
            'event', public.review_event_json(e), 'dueOn', i.due_on) order by l.position), '[]'::jsonb)
        from public.review_sheet_items l
        join public.review_items i on (i.owner_id, i.id) = (l.owner_id, l.item_id)
        left join public.review_events e on e.owner_id = l.owner_id and e.item_id = l.item_id
            and e.id = coalesce(l.review_event_id, (
                select d.id from public.review_events d where d.owner_id = l.owner_id
                    and d.item_id = l.item_id and d.reviewed_on = p_reviewed_on
            ))
        where l.owner_id = s.owner_id and l.sheet_id = s.id and l.position = any(p_positions)
    ))
    from public.review_sheets s
    where s.owner_id = (select auth.uid()) and s.owner_id = p_owner_id and s.id = p_sheet_id;
$$;

-- 单条 SELECT 拿到同一快照的版本与完整历史，不受网关每次返回行数的限制。
create function public.get_rating_context(p_owner_id text, p_sheet_id uuid, p_position integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object('itemId', i.id, 'createdAt', i.created_at, 'revision', i.revision,
        'dueOn', i.due_on, 'linkedEventId', l.review_event_id, 'history', (
            select coalesce(jsonb_agg(public.review_event_json(e) order by e.reviewed_at), '[]'::jsonb)
            from public.review_events e where e.owner_id = i.owner_id and e.item_id = i.id
        ))
    from public.review_sheet_items l
    join public.review_items i on (i.owner_id, i.id) = (l.owner_id, l.item_id)
    where l.owner_id = (select auth.uid()) and l.owner_id = p_owner_id
        and l.sheet_id = p_sheet_id and l.position = p_position;
$$;

create function public.save_sheet_rating(
    p_owner_id text, p_sheet_id uuid, p_position integer, p_reviewed_at timestamptz,
    p_rating integer, p_expected_revision bigint, p_expected_event_id uuid,
    p_expected_rating integer, p_schedule jsonb
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
    caller_id text := auth.uid();
    review_day date := (p_reviewed_at at time zone 'Asia/Shanghai')::date;
    item public.review_items%rowtype;
    linked_id uuid;
    event public.review_events%rowtype;
    outcome text;
    card jsonb;
    due_at timestamptz;
    paper_day date;
    latest public.review_events%rowtype;
    history_count bigint;
begin
    if caller_id is null or caller_id is distinct from p_owner_id then
        raise exception using errcode = '42501', message = '当前账号无权录入这份复习单';
    end if;
    if p_reviewed_at is null or not isfinite(p_reviewed_at) or p_reviewed_at > now()
        or p_rating is null or p_rating not between 1 and 4
        or p_expected_revision is null or p_expected_revision < 0
        or (p_expected_event_id is null) <> (p_expected_rating is null)
        or p_expected_rating not between 1 and 4 then
        raise exception using errcode = '22023', message = '请核对实际复习时间、四档评分和更正的原记录';
    end if;

    -- 两张纸或两台设备同时录同一项时，等前一笔事务结束再读取关联和评分。
    select i.* into item from public.review_sheet_items l
    join public.review_items i on (i.owner_id, i.id) = (l.owner_id, l.item_id)
    where l.owner_id = caller_id and l.sheet_id = p_sheet_id and l.position = p_position
    for update of i;
    if not found then
        raise exception using errcode = '42501', message = '无法访问原单的这道题';
    end if;
    select l.review_event_id into linked_id from public.review_sheet_items l
    where l.owner_id = caller_id and l.sheet_id = p_sheet_id and l.position = p_position;
    select e.* into event from public.review_events e where e.owner_id = caller_id and e.item_id = item.id
        and case when linked_id is null then e.reviewed_on = review_day else e.id = linked_id end;

    if p_expected_event_id is not null and (event.id is distinct from p_expected_event_id
            or event.reviewed_at is distinct from p_reviewed_at) then
        outcome := 'conflict';
    elsif event.id is not null and event.reviewed_on <> review_day then
        outcome := 'conflict';
    elsif event.rating = p_rating then
        outcome := 'unchanged';
    elsif event.id is not null and event.rating is distinct from p_expected_rating then
        outcome := 'conflict';
    elsif item.revision <> p_expected_revision then
        outcome := 'stale';
    else
        if event.id is null then
            insert into public.review_events (owner_id, sheet_id, item_id, reviewed_at, rating)
            values (caller_id, p_sheet_id, item.id, p_reviewed_at, p_rating) returning * into event;
        else
            -- 更正仅修改评分；实际早读时间和第一次录回的时间都保留。
            update public.review_events e set rating = p_rating where e.id = event.id returning * into event;
        end if;

        select count(*) into history_count from public.review_events e
        where e.owner_id = caller_id and e.item_id = item.id;
        select e.* into latest from public.review_events e
        where e.owner_id = caller_id and e.item_id = item.id order by e.reviewed_on desc limit 1;

        card := p_schedule->'fsrsState';
        due_at := (p_schedule->>'fsrsDueAt')::timestamptz;
        paper_day := (due_at at time zone 'Asia/Shanghai')::date;
        if latest.rating = 1 or paper_day <= latest.reviewed_on then
            paper_day := latest.reviewed_on + 1;
        end if;
        -- 排程由锁定版本的 FSRS 回放产生。核对数据库里的实际次数、末次复习和早读规则，
        -- 拒绝残缺或对应其他历史的状态。任一检查失败会连同前面的评分写入一起回滚。
        if (jsonb_typeof(card) = 'object'
            and jsonb_typeof(card->'stability') = 'number' and jsonb_typeof(card->'difficulty') = 'number'
            and jsonb_typeof(card->'elapsed_days') = 'number' and jsonb_typeof(card->'scheduled_days') = 'number'
            and jsonb_typeof(card->'lapses') = 'number' and jsonb_typeof(card->'learning_steps') = 'number'
            and card->'state' in ('1'::jsonb, '2'::jsonb, '3'::jsonb)
            and card->'reps' = to_jsonb(history_count) and p_schedule->'reviewCount' = to_jsonb(history_count)
            and (card->>'last_review')::timestamptz = date_trunc('milliseconds', latest.reviewed_at)
            and isfinite(due_at) and (card->>'due')::timestamptz = due_at
            and due_at >= date_trunc('milliseconds', latest.reviewed_at)
            and (p_schedule->>'dueOn')::date = paper_day) is not true then
            raise exception using errcode = '22023', message = '排程与实际评分历史不符，请重读后再提交';
        end if;
        update public.review_items i set fsrs_state = card, fsrs_due_at = due_at, due_on = paper_day,
            revision = i.revision + 1 where i.id = item.id returning * into item;
        outcome := 'saved';
    end if;
    if outcome in ('saved', 'unchanged') and linked_id is null then
        update public.review_sheet_items set review_event_id = event.id
        where owner_id = caller_id and sheet_id = p_sheet_id and position = p_position;
    end if;
    return jsonb_build_object('status', outcome, 'event', case when event.id is not null
        then public.review_event_json(event) end, 'revision', item.revision, 'dueOn', item.due_on);
end;
$$;

revoke all on function public.review_event_json(public.review_events),
    public.get_sheet_ratings(text, uuid, date, integer[]), public.get_rating_context(text, uuid, integer),
    public.save_sheet_rating(text, uuid, integer, timestamptz, integer, bigint, uuid, integer, jsonb)
    from public, anon, authenticated;
grant execute on function public.review_event_json(public.review_events),
    public.get_sheet_ratings(text, uuid, date, integer[]), public.get_rating_context(text, uuid, integer),
    public.save_sheet_rating(text, uuid, integer, timestamptz, integer, bigint, uuid, integer, jsonb)
    to authenticated;
