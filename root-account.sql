-- 共享守护管理员账号 root
-- 先在 Supabase Dashboard -> Authentication -> Users 添加用户：
--   email: 1606362062+root@qq.com
--   password: 你设定的共享密码
--   勾选 Auto Confirm User
-- 然后执行本文件，把该用户设为仅守护模块管理员。

insert into public.admin_users (user_id, email, role, modules, note)
select id, email, 'antiblack', array['anti'], '共享守护账号'
from auth.users
where email = '1606362062+root@qq.com'
on conflict (user_id) do update
set email = excluded.email,
    role = 'antiblack',
    modules = array['anti'],
    note = excluded.note;
