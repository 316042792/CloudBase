-- 保留现有 RPC 签名和授权，仅替换评分事务。历史评分及排程无需迁移。
create or replace function public.save_sheet_rating(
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
    if p_reviewed_at is null or not isfinite(p_reviewed_at) or review_day > (now() at time zone 'Asia/Shanghai')::date
        or p_rating is null or p_rating not between 1 and 4
        or p_expected_revision is null or p_expected_revision < 0
        or (p_expected_event_id is null) <> (p_expected_rating is null)
        or p_expected_rating not between 1 and 4 then
        raise exception using errcode = '22023', message = '请核对复习日期、四档评分和更正的原记录';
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
            -- 新增评分与客户端 FSRS 回放共用 07:30。旧单重试和更正仍用已有评分的精确时刻。
            if p_reviewed_at <> ((review_day + time '07:30') at time zone 'Asia/Shanghai') then
                raise exception using errcode = '22023', message = '请刷新评分页面，按复习日期重新提交';
            end if;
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
