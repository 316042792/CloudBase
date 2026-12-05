-- 用一个快照取出版式与完整题号范围，避免网关行数限制或分页读取途中另一台设备完成排版。
create function public.get_sheet_layout(p_owner_id text, p_sheet_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
    select jsonb_build_object('version', s.layout_version, 'ranges', (
        select case when count(i.first_page) > 0 then
            jsonb_agg(jsonb_build_object('position', i.position, 'firstPage', i.first_page,
                                        'lastPage', i.last_page) order by i.position)
        end
        from public.review_sheet_items i where i.owner_id = s.owner_id and i.sheet_id = s.id
    ))
    from public.review_sheets s
    where s.owner_id = (select auth.uid()) and s.owner_id = p_owner_id and s.id = p_sheet_id;
$$;

-- 单头行锁串行化同一原单的首次保存。普通账号仍无权直接更新单头和明细。
create function public.save_sheet_layout(p_owner_id text, p_sheet_id uuid, p_version integer, p_ranges jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
    caller_id text := auth.uid();
    stored_version integer;
    item_count bigint;
    frozen_count bigint;
    valid_ranges boolean;
    same_ranges boolean;
begin
    if caller_id is null or caller_id is distinct from p_owner_id then
        raise exception using errcode = '42501', message = '当前账号无权保存这份复习单的分页';
    end if;
    select s.layout_version into stored_version from public.review_sheets s
    where s.owner_id = caller_id and s.id = p_sheet_id for update;
    if not found then
        raise exception using errcode = '42501', message = '无法访问这份复习单';
    end if;
    if stored_version is distinct from p_version then
        raise exception using errcode = '23505', message = '复习单版式版本不同，请重新读取原单';
    end if;
    if jsonb_typeof(p_ranges) is distinct from 'array' then
        raise exception using errcode = '22023', message = '请提供完整的题号与页码范围';
    end if;

    select count(*), count(first_page) into item_count, frozen_count from public.review_sheet_items
    where owner_id = caller_id and sheet_id = p_sheet_id;
    if item_count = 0 or item_count <> jsonb_array_length(p_ranges) then
        raise exception using errcode = '22023', message = '分页项数与原单不一致';
    end if;

    -- 每个题号恰好出现一次；每题从上一题的末页或下一页开始，第 1 题必须起于第 1 页。
    with proposed as (
        select entry.idx, entry.value, r.position, r."firstPage" as first_page, r."lastPage" as last_page,
               lag(r."lastPage", 1, 0) over (order by entry.idx) as previous_last
        from jsonb_array_elements(p_ranges) with ordinality as entry(value, idx)
        cross join lateral jsonb_to_record(entry.value) as r(position integer, "firstPage" integer, "lastPage" integer)
    )
    select bool_and((i.position is not null and p.position = p.idx and p.first_page > 0
                     and p.last_page >= p.first_page and p.first_page::bigint - p.previous_last between 0 and 1
                     and p.value @> jsonb_build_object('position', p.position, 'firstPage', p.first_page,
                                                       'lastPage', p.last_page)) is true),
           bool_and(i.first_page is not distinct from p.first_page and i.last_page is not distinct from p.last_page)
    into valid_ranges, same_ranges
    from proposed p left join public.review_sheet_items i
      on i.owner_id = caller_id and i.sheet_id = p_sheet_id and i.position = p.idx;

    if not valid_ranges then
        raise exception using errcode = '22023', message = '原题号和页码必须从一开始并连续排列';
    end if;
    if frozen_count = 0 then
        update public.review_sheet_items i set first_page = r."firstPage", last_page = r."lastPage"
        from jsonb_to_recordset(p_ranges) as r(position integer, "firstPage" integer, "lastPage" integer)
        where i.owner_id = caller_id and i.sheet_id = p_sheet_id and i.position = r.position;
    elsif frozen_count <> item_count or not same_ranges then
        raise exception using errcode = '23505', message = '原单已保存另一份分页，请重新读取原单';
    end if;
    return jsonb_build_object('sheetId', p_sheet_id, 'version', stored_version, 'itemCount', item_count);
end;
$$;

revoke all on function public.get_sheet_layout(text, uuid),
    public.save_sheet_layout(text, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.get_sheet_layout(text, uuid),
    public.save_sheet_layout(text, uuid, integer, jsonb) to authenticated;
