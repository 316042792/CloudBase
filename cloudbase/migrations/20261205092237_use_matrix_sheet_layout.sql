-- 单头默认使用速勾版。ALTER 的单头表锁与首次生成、冻结分页互斥，直至这次切换结束。
do $$
begin
    alter table public.review_sheets alter column layout_version set default 2;

    -- 只切换尚无分页的旧单；任一题已记下页码，都保留原版式供重打。
    update public.review_sheets s
    set layout_version = 2
    where s.layout_version = 1
      and not exists (
          select 1 from public.review_sheet_items i
          where i.owner_id = s.owner_id and i.sheet_id = s.id and i.first_page is not null
      );
end;
$$;
