-- 满月陪耀文 · 管理员模块权限 + 独立守护管理员角色
-- 在 Supabase SQL Editor 中执行；本文件可重复执行。
--
-- 说明：
--   1. 主管理员仍是 role = 'admin'，默认拥有全部模块；
--   2. 新增 role = 'antiblack'，用于独立的守护管理员账号；
--   3. modules 控制主管理页可见模块，守护表写入按 has_admin_module('antiblack') 校验；
--   4. auth.users 的账号仍由 Supabase Auth 管理，这里只保存邮箱快照和模块权限。

-- ---------- 模块字段、邮箱和角色 ----------
alter table public.admin_users
  add column if not exists modules text[] not null
  default array['overview', 'tasks', 'anti', 'config', 'data', 'permissions'];

alter table public.admin_users
  add column if not exists email text;

-- 给已有管理员补邮箱快照
update public.admin_users a
set email = u.email
from auth.users u
where u.id = a.user_id
  and (a.email is null or a.email = '');

-- 角色允许新增 antiblack；兼容旧的 admin / editor
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_users'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.admin_users drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.admin_users
  add constraint admin_users_role_check
  check (role in ('admin', 'editor', 'antiblack'));

alter table public.admin_users
  drop constraint if exists admin_users_modules_check;

alter table public.admin_users
  add constraint admin_users_modules_check
  check (modules <@ array['overview', 'tasks', 'anti', 'config', 'data', 'permissions']);

-- ---------- 权限判断函数 ----------
create or replace function public.has_admin_module(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and (
        role = 'admin'
        or p_module = any(modules)
      )
  );
$$;

revoke all on function public.has_admin_module(text) from public;
grant execute on function public.has_admin_module(text) to authenticated;

-- ---------- 主管理员可列出、修改管理员权限 ----------
grant select, insert, update on table public.admin_users to authenticated;

drop policy if exists "admin permissions read" on public.admin_users;
create policy "admin permissions read"
  on public.admin_users
  for select
  to authenticated
  using (public.has_admin_module('permissions'));

drop policy if exists "admin permissions insert" on public.admin_users;
create policy "admin permissions insert"
  on public.admin_users
  for insert
  to authenticated
  with check (public.has_admin_module('permissions'));

drop policy if exists "admin permissions update" on public.admin_users;
create policy "admin permissions update"
  on public.admin_users
  for update
  to authenticated
  using (public.has_admin_module('permissions'))
  with check (public.has_admin_module('permissions'));

-- ---------- 守护写入权限：主管理员 / 守护管理员 ----------
drop policy if exists "antiblack batches admin insert" on public.antiblack_batches;
create policy "antiblack batches admin insert"
  on public.antiblack_batches for insert
  to authenticated
  with check (public.has_admin_module('antiblack'));

drop policy if exists "antiblack batches admin update" on public.antiblack_batches;
create policy "antiblack batches admin update"
  on public.antiblack_batches for update
  to authenticated
  using (public.has_admin_module('antiblack'))
  with check (public.has_admin_module('antiblack'));

drop policy if exists "antiblack batches admin delete" on public.antiblack_batches;
create policy "antiblack batches admin delete"
  on public.antiblack_batches for delete
  to authenticated
  using (public.has_admin_module('antiblack'));

drop policy if exists "antiblack admin insert" on public.antiblack_tasks;
create policy "antiblack admin insert"
  on public.antiblack_tasks for insert
  to authenticated
  with check (public.has_admin_module('antiblack'));

drop policy if exists "antiblack admin update" on public.antiblack_tasks;
create policy "antiblack admin update"
  on public.antiblack_tasks for update
  to authenticated
  using (public.has_admin_module('antiblack'))
  with check (public.has_admin_module('antiblack'));

drop policy if exists "antiblack admin delete" on public.antiblack_tasks;
create policy "antiblack admin delete"
  on public.antiblack_tasks for delete
  to authenticated
  using (public.has_admin_module('antiblack'));

drop policy if exists "antiblack images admin insert" on storage.objects;
create policy "antiblack images admin insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'antiblack-images' and public.has_admin_module('antiblack'));

drop policy if exists "antiblack images admin update" on storage.objects;
create policy "antiblack images admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'antiblack-images' and public.has_admin_module('antiblack'))
  with check (bucket_id = 'antiblack-images' and public.has_admin_module('antiblack'));

drop policy if exists "antiblack images admin delete" on storage.objects;
create policy "antiblack images admin delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'antiblack-images' and public.has_admin_module('antiblack'));
