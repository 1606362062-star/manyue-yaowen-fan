-- 修复守护 RLS：moon 等只拥有 anti 模块的守护管理员无法写入的问题
-- 本文件不包含任何守护目标数据，可安全执行。
begin;

drop policy if exists "antiblack batches admin insert" on public.antiblack_batches;
create policy "antiblack batches admin insert" on public.antiblack_batches for insert to authenticated with check (public.has_admin_module('anti'));

drop policy if exists "antiblack batches admin update" on public.antiblack_batches;
create policy "antiblack batches admin update" on public.antiblack_batches for update to authenticated using (public.has_admin_module('anti')) with check (public.has_admin_module('anti'));

drop policy if exists "antiblack batches admin delete" on public.antiblack_batches;
create policy "antiblack batches admin delete" on public.antiblack_batches for delete to authenticated using (public.has_admin_module('anti'));

drop policy if exists "antiblack admin insert" on public.antiblack_tasks;
create policy "antiblack admin insert" on public.antiblack_tasks for insert to authenticated with check (public.has_admin_module('anti'));

drop policy if exists "antiblack admin update" on public.antiblack_tasks;
create policy "antiblack admin update" on public.antiblack_tasks for update to authenticated using (public.has_admin_module('anti')) with check (public.has_admin_module('anti'));

drop policy if exists "antiblack admin delete" on public.antiblack_tasks;
create policy "antiblack admin delete" on public.antiblack_tasks for delete to authenticated using (public.has_admin_module('anti'));

drop policy if exists "antiblack images admin insert" on storage.objects;
create policy "antiblack images admin insert" on storage.objects for insert to authenticated with check (bucket_id = 'antiblack-images' and public.has_admin_module('anti'));

drop policy if exists "antiblack images admin update" on storage.objects;
create policy "antiblack images admin update" on storage.objects for update to authenticated using (bucket_id = 'antiblack-images' and public.has_admin_module('anti')) with check (bucket_id = 'antiblack-images' and public.has_admin_module('anti'));

drop policy if exists "antiblack images admin delete" on storage.objects;
create policy "antiblack images admin delete" on storage.objects for delete to authenticated using (bucket_id = 'antiblack-images' and public.has_admin_module('anti'));

commit;
