-- 生成和冻结都访问单头。ALTER 的表锁使切换与这两个操作依次完成。
do $$
begin
    alter table public.review_sheets alter column layout_version set default 3;

    -- 已有任何分页记录，就保留该单的原版式和全部页码。
    update public.review_sheets s
    set layout_version = 3
    where s.layout_version in (1, 2)
      and not exists (
          select 1 from public.review_sheet_items i
          where i.owner_id = s.owner_id and i.sheet_id = s.id and i.first_page is not null
      );
end;
$$;
