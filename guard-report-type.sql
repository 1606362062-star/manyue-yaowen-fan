-- 守护条目举报类型
-- 用于公开守护页的分类筛选：账号举报 / 视频举报 / 图集举报 / 笔记举报 / 其他

alter table public.antiblack_tasks
  add column if not exists report_type text;

alter table public.antiblack_tasks
  drop constraint if exists antiblack_tasks_report_type_check;

alter table public.antiblack_tasks
  add constraint antiblack_tasks_report_type_check
  check (
    report_type is null
    or report_type in ('account', 'video', 'images', 'note', 'other')
  );
