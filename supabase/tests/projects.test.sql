-- Assertions for 20261107000001_projects_members_roles.sql.
-- Run: psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 -f supabase/tests/projects.test.sql <database>
-- Needs the stub + both migrations applied. Everything runs in a transaction that is rolled back.
\set ON_ERROR_STOP on
begin;

\ir helpers.sql

-- ===================== fixtures =====================
-- S owner, A admin, E editor, C contributor, V viewer, X stranger, N later invitee, U unconfirmed email.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (qtest.u('S'), 's@example.com', now(), '{"full_name":"Siti Owner"}'),
  (qtest.u('A'), 'a@example.com', now(), '{"full_name":"Adi Admin"}'),
  (qtest.u('E'), 'e@example.com', now(), '{"full_name":"Eka Editor"}'),
  (qtest.u('C'), 'c@example.com', now(), '{"full_name":"Citra Contributor"}'),
  (qtest.u('V'), 'v@example.com', now(), '{"full_name":"Vino Viewer"}'),
  (qtest.u('X'), 'x@example.com', now(), '{"full_name":"Xena Stranger"}'),
  (qtest.u('N'), 'n@example.com', now(), '{"full_name":"Nina Newcomer"}'),
  (qtest.u('U'), 'u@example.com', null,  '{"full_name":"Udin Unverified"}');

-- ===================== 1. create_project =====================
select qtest.as_user('S');
select qtest.put('p1', public.create_project('  Road Survey  ', 'Jalan desa')::text);
select qtest.check((select name from public.projects where id = qtest.get('p1')::uuid) = 'Road Survey', 'name trimmed');
select qtest.check((select role from public.project_members
                    where project_id = qtest.get('p1')::uuid and user_id = qtest.u('S')) = 'owner', 'creator is owner member');
select qtest.check((select count(*) from public.activity_logs
                    where project_id = qtest.get('p1')::uuid and action = 'project.created') = 1, 'creation logged');
select qtest.expect_error($$select public.create_project('', null)$$, 'invalid_name');
select qtest.expect_error($$select public.create_project('   ', null)$$, 'invalid_name');
select qtest.expect_error($$select public.create_project(repeat('x', 121), null)$$, 'invalid_name');
select qtest.expect_error($$select public.create_project('ok', repeat('d', 2001))$$, 'invalid_description');

-- Clients cannot write the protected tables directly or alter ownership/token columns.
select qtest.expect_state($$insert into public.projects (name, owner_id) values ('x', qtest.u('S'))$$, '42501');
select qtest.expect_state($$insert into public.project_members (project_id, user_id, role)
                            values (qtest.get('p1')::uuid, qtest.u('X'), 'owner')$$, '42501');
select qtest.expect_state($$update public.project_members set role = 'owner' where user_id = qtest.u('S')$$, '42501');
select qtest.expect_state($$delete from public.project_members where user_id = qtest.u('S')$$, '42501');
select qtest.expect_state($$insert into public.activity_logs (project_id, action, entity_type)
                            values (qtest.get('p1')::uuid, 'x', 'y')$$, '42501');
select qtest.expect_state($$update public.projects set owner_id = qtest.u('X') where id = qtest.get('p1')::uuid$$, '42501');
select qtest.expect_state($$select token_hash from public.project_invitations$$, '42501');
select qtest.expect_state($$select private.log_activity(qtest.get('p1')::uuid, 'x', 'y')$$, '42501');

-- Owner invariant holds after creation (forces the deferred check to run now).
set constraints all immediate;
set constraints all deferred;

-- ===================== 2. invitations and joining =====================
select qtest.put('tA', public.create_invitation(qtest.get('p1')::uuid, 'A@Example.com ', 'admin'));
select qtest.put('tE', public.create_invitation(qtest.get('p1')::uuid, 'e@example.com', 'editor'));
select qtest.put('tC', public.create_invitation(qtest.get('p1')::uuid, 'c@example.com', 'contributor'));
select qtest.put('tV', public.create_invitation(qtest.get('p1')::uuid, 'v@example.com', 'viewer'));
select qtest.put('tN', public.create_invitation(qtest.get('p1')::uuid, 'n@example.com', 'viewer'));
select qtest.put('tU', public.create_invitation(qtest.get('p1')::uuid, 'u@example.com', 'viewer'));
select qtest.check(length(qtest.get('tA')) = 64, 'token has 64 hex chars (two UUIDs)');
select qtest.check((select email from public.project_invitations where role = 'admin') = 'a@example.com', 'email normalised');
select qtest.expect_error($$select public.create_invitation(qtest.get('p1')::uuid, 'x@example.com', 'owner')$$, 'role_not_allowed');
select qtest.expect_error($$select public.create_invitation(qtest.get('p1')::uuid, 'not-an-email', 'viewer')$$, 'invalid_email');
select qtest.expect_error($$select public.create_invitation(qtest.get('p1')::uuid, 'S@example.com', 'viewer')$$, 'already_member');

-- Joining
select qtest.as_user('A');
select qtest.check(public.accept_invitation(qtest.get('tA')) = qtest.get('p1')::uuid, 'accept returns project id');
select qtest.expect_error(format($$select public.accept_invitation(%L)$$, qtest.get('tA')), 'invitation_used');
select qtest.as_user('E'); select public.accept_invitation(qtest.get('tE'));
select qtest.as_user('C'); select public.accept_invitation(qtest.get('tC'));
select qtest.as_user('V'); select public.accept_invitation(qtest.get('tV'));
select qtest.as_owner();
select qtest.check((select string_agg(role::text, ',' order by role) from public.project_members
                    where project_id = qtest.get('p1')::uuid and user_id <> qtest.u('S')) = 'viewer,contributor,editor,admin', 'roles assigned from invitations');

-- Negative joins
select qtest.as_user('X');
select qtest.expect_error(format($$select public.accept_invitation(%L)$$, qtest.get('tN')), 'email_mismatch');
select qtest.expect_error($$select public.accept_invitation('not-a-real-token')$$, 'invitation_invalid');
select qtest.expect_error($$select public.accept_invitation(null)$$, 'invitation_invalid');
select qtest.as_user('U');
select qtest.expect_error(format($$select public.accept_invitation(%L)$$, qtest.get('tU')), 'email_unconfirmed');
select qtest.as_owner();
update public.project_invitations set expires_at = now() - interval '1 day' where email = 'n@example.com';
select qtest.as_user('N');
select qtest.expect_error(format($$select public.accept_invitation(%L)$$, qtest.get('tN')), 'invitation_expired');
select qtest.as_owner();
update public.project_invitations set expires_at = now() + interval '7 days' where email = 'n@example.com';

-- Re-inviting replaces the pending invitation and invalidates the old token.
select qtest.as_user('S');
select qtest.put('tN2', public.create_invitation(qtest.get('p1')::uuid, 'n@example.com', 'viewer'));
select qtest.check(qtest.get('tN') <> qtest.get('tN2'), 'new token issued');
select qtest.check((select count(*) from public.project_invitations where email = 'n@example.com' and accepted_at is null) = 1, 'one pending invite per email');
select qtest.as_user('N');
select qtest.expect_error(format($$select public.accept_invitation(%L)$$, qtest.get('tN')), 'invitation_invalid');
select public.accept_invitation(qtest.get('tN2'));
select qtest.check((select role from public.project_members where user_id = qtest.u('N')) = 'viewer', 'N joined as viewer');

-- ===================== 3. read isolation =====================
select qtest.as_user('X');
select qtest.check(qtest.n('select 1 from public.projects') = 0, 'stranger sees no projects');
select qtest.check(qtest.n('select 1 from public.project_members') = 0, 'stranger sees no members');
select qtest.check(qtest.n('select 1 from public.activity_logs') = 0, 'stranger sees no activity');
select qtest.check(qtest.n('select id from public.project_invitations') = 0, 'stranger sees no invitations');
select qtest.check(qtest.n(format('select 1 from public.profiles where id = %L', qtest.u('S'))) = 0, 'stranger cannot read owner profile');
select qtest.check(qtest.n(format('select 1 from public.profiles where id = %L', qtest.u('X'))) = 1, 'user reads own profile');

select qtest.as_user('V');
select qtest.check(qtest.n('select 1 from public.projects') = 1, 'viewer sees the project');
select qtest.check(qtest.n('select 1 from public.project_members') = 6, 'viewer sees the roster');
select qtest.check(qtest.n('select 1 from public.activity_logs') > 0, 'viewer sees activity');
select qtest.check(qtest.n('select id from public.project_invitations') = 0, 'viewer cannot see invitations');
select qtest.check(qtest.n(format('select 1 from public.profiles where id = %L', qtest.u('S'))) = 1, 'co-member profile is readable');

select qtest.as_user('A');
select qtest.check(qtest.n('select id from public.project_invitations') = 6, 'admin sees invitations (5 accepted + 1 pending)');

-- ===================== 4. project settings: update, archive, delete =====================
select qtest.as_user('V');
select qtest.check(qtest.affected($$update public.projects set name = 'hack' where id = qtest.get('p1')::uuid$$) = 0, 'viewer cannot update');
select qtest.as_user('E');
select qtest.check(qtest.affected($$update public.projects set name = 'hack' where id = qtest.get('p1')::uuid$$) = 0, 'editor cannot update');
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p1')::uuid$$) = 0, 'editor cannot delete');
select qtest.as_user('X');
select qtest.check(qtest.affected($$update public.projects set name = 'hack' where id = qtest.get('p1')::uuid$$) = 0, 'stranger cannot update');

select qtest.as_user('A');
select qtest.check(qtest.affected($$update public.projects set name = 'Road Survey v2' where id = qtest.get('p1')::uuid$$) = 1, 'admin can update');
select qtest.check((select metadata -> 'fields' from public.activity_logs
                    where project_id = qtest.get('p1')::uuid and action = 'project.updated') = '["name"]'::jsonb, 'update logged with changed fields');
select qtest.expect_state($$update public.projects set default_crs = 'nonsense' where id = qtest.get('p1')::uuid$$, '23514');
select qtest.expect_state($$update public.projects set default_basemap = 'moon' where id = qtest.get('p1')::uuid$$, '23514');
select qtest.check(qtest.affected($$update public.projects set default_crs = 'EPSG:32749', default_basemap = 'satellite' where id = qtest.get('p1')::uuid$$) = 1, 'settings update');
select qtest.check(qtest.affected($$update public.projects set archived_at = now() where id = qtest.get('p1')::uuid$$) = 1, 'admin can archive');
select qtest.check(qtest.affected($$update public.projects set archived_at = null where id = qtest.get('p1')::uuid$$) = 1, 'admin can unarchive');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p1')::uuid
                    and action in ('project.archived', 'project.unarchived')) = 2, 'archive/unarchive logged');
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p1')::uuid$$) = 0, 'admin cannot delete');

-- ===================== 5. member management =====================
select qtest.as_user('E');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('V'), 'editor')$$, 'forbidden');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('V'))$$, 'forbidden');
select qtest.expect_error($$select public.create_invitation(qtest.get('p1')::uuid, 'z@example.com', 'viewer')$$, 'forbidden');
select qtest.as_user('X');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('V'), 'editor')$$, 'forbidden');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('S'))$$, 'forbidden');

select qtest.as_user('A');
select public.change_member_role(qtest.get('p1')::uuid, qtest.u('C'), 'editor');
select qtest.check((select role from public.project_members where user_id = qtest.u('C')) = 'editor', 'admin can change roles');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('E'), 'admin')$$, 'role_not_allowed');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('E'), 'owner')$$, 'use_transfer');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('S'), 'viewer')$$, 'owner_protected');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('A'), 'viewer')$$, 'cannot_change_own_role');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('X'), 'viewer')$$, 'member_not_found');
select qtest.expect_error($$select public.create_invitation(qtest.get('p1')::uuid, 'z@example.com', 'admin')$$, 'role_not_allowed');

select qtest.as_user('S');
select public.change_member_role(qtest.get('p1')::uuid, qtest.u('V'), 'admin');   -- owner may appoint admins
select qtest.as_user('A');
select qtest.expect_error($$select public.change_member_role(qtest.get('p1')::uuid, qtest.u('V'), 'viewer')$$, 'role_not_allowed');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('V'))$$, 'role_not_allowed');
select qtest.as_user('S');
select public.change_member_role(qtest.get('p1')::uuid, qtest.u('V'), 'viewer');

select qtest.as_user('A');
select public.remove_member(qtest.get('p1')::uuid, qtest.u('C'));
select qtest.check(not exists (select 1 from public.project_members where user_id = qtest.u('C')), 'admin removed contributor/editor');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('S'))$$, 'owner_protected');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('X'))$$, 'member_not_found');
select qtest.as_user('C');
select qtest.check(qtest.n('select 1 from public.projects') = 0, 'removed member loses access immediately');

select qtest.as_user('V');
select public.remove_member(qtest.get('p1')::uuid, qtest.u('V'));                  -- leave
select qtest.check(qtest.n('select 1 from public.projects') = 0, 'member who left loses access');
select qtest.check(qtest.n(format('select 1 from public.profiles where id = %L', qtest.u('S'))) = 0, 'profile visibility ends with shared project');
select qtest.as_user('S');
select qtest.expect_error($$select public.remove_member(qtest.get('p1')::uuid, qtest.u('S'))$$, 'owner_must_transfer');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p1')::uuid
                    and action in ('member.role_changed', 'member.removed', 'member.left', 'member.joined')) >= 9, 'member events logged');

-- ===================== 6. revoking invitations =====================
select qtest.put('invU', (select id::text from public.project_invitations where email = 'u@example.com'));
select qtest.put('invA', (select id::text from public.project_invitations where email = 'a@example.com'));
select qtest.put('tK', public.create_invitation(qtest.get('p1')::uuid, 'k@example.com', 'admin'));
select qtest.put('invK', (select id::text from public.project_invitations where email = 'k@example.com'));
select qtest.as_user('A');
select qtest.expect_error($$select public.revoke_invitation(qtest.get('invK')::uuid)$$, 'role_not_allowed');
select qtest.expect_error($$select public.revoke_invitation(qtest.get('invA')::uuid)$$, 'invitation_used');
select qtest.expect_error($$select public.revoke_invitation(gen_random_uuid())$$, 'invitation_not_found');
select qtest.as_user('E');
select qtest.expect_error($$select public.revoke_invitation(qtest.get('invU')::uuid)$$, 'forbidden');
select qtest.as_user('A');
select public.revoke_invitation(qtest.get('invU')::uuid);
select qtest.check(not exists (select 1 from public.project_invitations where email = 'u@example.com'), 'invitation revoked');
select qtest.as_user('S');
select public.revoke_invitation(qtest.get('invK')::uuid);

-- ===================== 7. invitation preview =====================
select qtest.put('tP', public.create_invitation(qtest.get('p1')::uuid, 'p@example.com', 'viewer'));
select qtest.as_user('X');
select qtest.check((select status from public.get_invitation_preview(qtest.get('tP'))) = 'valid', 'preview valid');
select qtest.check((select project_name from public.get_invitation_preview(qtest.get('tP'))) = 'Road Survey v2', 'preview shows project name');
select qtest.check((select status from public.get_invitation_preview(qtest.get('tA'))) = 'used', 'preview used');
select qtest.check((select status from public.get_invitation_preview('zzz')) = 'invalid', 'preview invalid');
select qtest.as_owner();
update public.project_invitations set expires_at = now() - interval '1 day' where email = 'p@example.com';
select qtest.as_user('X');
select qtest.check((select status from public.get_invitation_preview(qtest.get('tP'))) = 'expired', 'preview expired');

-- ===================== 8. dashboard RPCs =====================
select qtest.as_user('S');
select public.create_project('Alpha_100%', null);
select qtest.put('pb', public.create_project('beta', 'second')::text);
select qtest.check((select owned from public.project_counts()) = 3, 'counts: owned');
select qtest.check((select shared from public.project_counts()) = 0, 'counts: shared');
select qtest.check(qtest.affected($$update public.projects set archived_at = now() where id = qtest.get('pb')::uuid$$) = 1, 'archive beta');
select qtest.check((select owned from public.project_counts()) = 2 and (select archived from public.project_counts()) = 1, 'counts after archive');
select qtest.check((select string_agg(name, '|' order by name) from public.list_projects('all', null, 'name')) = 'Alpha_100%|Road Survey v2', 'list all (name sort, archived hidden)');
select qtest.check((select name from public.list_projects('archived')) = 'beta', 'list archived');
select qtest.check(qtest.n($$select 1 from public.list_projects('all', '%')$$) = 1, 'search escapes %');
select qtest.check((select name from public.list_projects('all', 'a_')) = 'Alpha_100%', 'search escapes _');
select qtest.check(qtest.n($$select 1 from public.list_projects('all', 'ROAD')$$) = 1, 'search is case-insensitive');
select qtest.check(qtest.n($$select 1 from public.list_projects('all', 'zzz-no-match')$$) = 0, 'search no match');
select qtest.check((select count(*) from public.list_projects('all', null, 'updated', 1, 0)) = 1
                   and (select max(total_count) from public.list_projects('all', null, 'updated', 1, 0)) = 2, 'pagination keeps total_count');
select qtest.check((select member_count from public.list_projects('owned') where id = qtest.get('p1')::uuid) = 4, 'member_count');
select qtest.check((select owner_name from public.list_projects('owned') where id = qtest.get('p1')::uuid) = 'Siti Owner', 'owner_name');
select qtest.check((select my_role from public.list_projects('owned') where id = qtest.get('p1')::uuid) = 'owner', 'my_role');
select qtest.check(qtest.n($$select 1 from public.list_recent_activity()$$) > 0, 'recent activity');
select qtest.check(qtest.n(format('select 1 from public.list_recent_activity(%L, 3)', qtest.get('p1'))) = 3, 'activity limit and project filter');

select qtest.as_user('A');
select qtest.check((select my_role from public.list_projects('shared')) = 'admin', 'shared scope shows my role');
select qtest.check(qtest.n($$select 1 from public.list_projects('owned')$$) = 0, 'admin owns nothing');
select qtest.check((select shared from public.project_counts()) = 1, 'shared count');

select qtest.as_user('X');
select qtest.check((select owned + shared + archived from public.project_counts()) = 0, 'stranger counts are zero');
select qtest.check(qtest.n($$select 1 from public.list_projects()$$) = 0 and qtest.n($$select 1 from public.list_recent_activity()$$) = 0, 'stranger lists are empty');

-- ===================== 9. ownership transfer and deletion =====================
select qtest.as_user('A');
select qtest.expect_error($$select public.transfer_ownership(qtest.get('p1')::uuid, qtest.u('E'))$$, 'forbidden');
select qtest.as_user('S');
select qtest.expect_error($$select public.transfer_ownership(qtest.get('p1')::uuid, qtest.u('X'))$$, 'member_not_found');
select qtest.expect_error($$select public.transfer_ownership(qtest.get('p1')::uuid, qtest.u('S'))$$, 'already_owner');
select public.transfer_ownership(qtest.get('p1')::uuid, qtest.u('A'));
select qtest.check((select owner_id from public.projects where id = qtest.get('p1')::uuid) = qtest.u('A'), 'owner_id updated');
select qtest.check((select role from public.project_members where user_id = qtest.u('A') and project_id = qtest.get('p1')::uuid) = 'owner', 'new owner role');
select qtest.check((select role from public.project_members where user_id = qtest.u('S') and project_id = qtest.get('p1')::uuid) = 'admin', 'old owner demoted to admin');
set constraints all immediate;     -- invariant must hold after the transfer
set constraints all deferred;
select qtest.expect_error($$select public.transfer_ownership(qtest.get('p1')::uuid, qtest.u('E'))$$, 'forbidden');
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p1')::uuid$$) = 0, 'former owner cannot delete');

-- The invariant trigger rejects direct tampering even by a privileged role.
select qtest.as_owner();
set constraints all immediate;
select qtest.expect_error($$update public.project_members set role = 'admin' where project_id = qtest.get('p1')::uuid and role = 'owner'$$, 'owner_invariant');
select qtest.expect_error($$delete from public.project_members where project_id = qtest.get('p1')::uuid and role = 'owner'$$, 'owner_invariant');
select qtest.expect_state($$insert into public.project_members (project_id, user_id, role) values (qtest.get('p1')::uuid, qtest.u('X'), 'owner')$$, '23505');
select qtest.expect_error($$update public.projects set owner_id = qtest.u('E') where id = qtest.get('p1')::uuid$$, 'owner_invariant');
set constraints all deferred;

select qtest.as_user('A');
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p1')::uuid$$) = 1, 'owner can delete');
select qtest.as_owner();
select qtest.check(qtest.n(format('select 1 from public.project_members where project_id = %L', qtest.get('p1'))) = 0
                   and qtest.n(format('select 1 from public.project_invitations where project_id = %L', qtest.get('p1'))) = 0
                   and qtest.n(format('select 1 from public.activity_logs where project_id = %L', qtest.get('p1'))) = 0, 'delete cascades');

-- ===================== 10. anonymous access (grant layer) =====================
select qtest.as_anon();
select qtest.expect_denied($$select 1 from public.projects$$);
select qtest.expect_denied($$select 1 from public.project_members$$);
select qtest.expect_denied($$select 1 from public.project_invitations$$);
select qtest.expect_denied($$select 1 from public.activity_logs$$);
select qtest.expect_denied($$select public.create_project('x', null)$$);
select qtest.expect_denied($$select * from public.list_projects()$$);
select qtest.expect_denied($$select * from public.project_counts()$$);
select qtest.expect_denied($$select * from public.list_recent_activity()$$);
select qtest.expect_denied($$select public.accept_invitation('x')$$);
select qtest.expect_denied($$select * from public.get_invitation_preview('x')$$);
select qtest.expect_denied($$select public.create_invitation(gen_random_uuid(), 'a@b.co', 'viewer')$$);
select qtest.expect_denied($$select public.change_member_role(gen_random_uuid(), gen_random_uuid(), 'viewer')$$);
select qtest.expect_denied($$select public.remove_member(gen_random_uuid(), gen_random_uuid())$$);
select qtest.expect_denied($$select public.transfer_ownership(gen_random_uuid(), gen_random_uuid())$$);
select qtest.expect_denied($$select public.revoke_invitation(gen_random_uuid())$$);

rollback;
\echo 'projects.test.sql: all assertions passed'
