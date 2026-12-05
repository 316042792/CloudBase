-- 客户端在首次提交前为每项分配 ID，网络中断后可用同一组 ID 安全重试。
grant insert (id) on public.review_items to authenticated;

create function public.save_review_items(p_owner_id text, p_items jsonb)
returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
    saved_items jsonb;
    saved_count bigint;
begin
    if auth.uid() is null or auth.uid() is distinct from p_owner_id then
        raise exception using errcode = '42501', message = '当前账号与录入档案不一致';
    end if;
    if jsonb_typeof(p_items) is distinct from 'array' then
        raise exception using errcode = '22023', message = '记忆项必须按数组提交';
    end if;
    if jsonb_array_length(p_items) = 0 or exists (
        select 1 from jsonb_array_elements(p_items) as entries(item)
        where jsonb_typeof(item -> 'id') is distinct from 'string'
           or jsonb_typeof(item -> 'description') is distinct from 'string'
    ) then
        raise exception using errcode = '22023', message = '每个记忆项都需要编号和描述';
    end if;

    insert into public.review_items (id, description)
        select entry.id, entry.description
        from jsonb_to_recordset(p_items) as entry(id uuid, description text)
        order by entry.id
        on conflict (id) do nothing;

    -- 只确认本档案中编号、描述均匹配的行。任一冲突会回滚本次新增的全部条目。
    select count(distinct stored.id),
           jsonb_agg(jsonb_build_object(
               'id', stored.id,
               'description', stored.description,
               'created_at', stored.created_at,
               'due_on', stored.due_on
           ) order by entries.position)
    into saved_count, saved_items
    from jsonb_array_elements(p_items) with ordinality as entries(item, position)
    join public.review_items as stored
      on stored.owner_id = p_owner_id
     and stored.id = (entries.item ->> 'id')::uuid
     and stored.description = (entries.item ->> 'description');

    if saved_count <> jsonb_array_length(p_items) then
        raise exception using errcode = '23505', message = '记忆项编号重复或与已保存的描述冲突';
    end if;
    return saved_items;
end;
$$;

revoke all privileges on function public.save_review_items(text, jsonb) from public, anon, authenticated;
grant execute on function public.save_review_items(text, jsonb) to authenticated;
