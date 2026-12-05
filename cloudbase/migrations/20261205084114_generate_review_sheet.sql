-- 按生成时间翻查本档案的历史单，同一时刻生成的单子按 ID 区分。
create index review_sheets_history_idx
    on public.review_sheets (owner_id, created_at desc, id desc);

-- 普通账号只能读取自己的原单。此函数核对会话后代为写入单头和明细。
create function public.generate_review_sheet(p_owner_id text, p_sheet_id uuid, p_target_date date)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
    caller_id text := auth.uid();
    sheet public.review_sheets%rowtype;
begin
    if caller_id is null or caller_id is distinct from p_owner_id
        or not exists (select 1 from public.review_profiles where owner_id = caller_id) then
        raise exception using errcode = '42501', message = '当前账号无法为这份档案生成复习单';
    end if;
    if p_sheet_id is null or p_target_date is null or not isfinite(p_target_date) then
        raise exception using errcode = '22023', message = '请提供复习单编号和有效的目标日期';
    end if;

    -- 同一单号的并发请求依次检查历史，避免回执丢失后按新进度覆盖原单。
    perform pg_advisory_xact_lock(hashtextextended(p_sheet_id::text, 0));
    select * into sheet from public.review_sheets where id = p_sheet_id;

    if found then
        if sheet.owner_id <> caller_id or sheet.target_date <> p_target_date then
            raise exception using errcode = '23505', message = '复习单编号与当前请求不符';
        end if;
    else
        -- 一次查询取得完整到期集合，单头、题号和原文使用同一个数据库快照。
        with due as materialized (
            select i.id, i.due_on, i.description
            from public.review_items as i
            where i.owner_id = caller_id and i.due_on <= p_target_date
        ), new_sheet as (
            insert into public.review_sheets (id, owner_id, target_date)
            select p_sheet_id, caller_id, p_target_date
            where exists (select 1 from due)
            returning *
        ), new_lines as (
            insert into public.review_sheet_items (owner_id, sheet_id, item_id, position, description_snapshot)
            select h.owner_id, h.id, d.id,
                   row_number() over (order by d.due_on, d.id)::integer, d.description
            from new_sheet as h cross join due as d
        )
        select * into sheet from new_sheet;

        if not found then
            return 'null'::jsonb;
        end if;
    end if;

    return jsonb_build_object('id', sheet.id, 'target_date', sheet.target_date, 'created_at', sheet.created_at);
end;
$$;

revoke all privileges on function public.generate_review_sheet(text, uuid, date) from public, anon, authenticated;
grant execute on function public.generate_review_sheet(text, uuid, date) to authenticated;
