-- Exclusivamente para Supabase LOCAL. No cargar este usuario en producción.
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
values('00000000-0000-0000-0000-000000000000','11111111-1111-4111-8111-111111111111','authenticated','authenticated','organizador@example.test',extensions.crypt('FutbolDemo2026!',extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
insert into auth.identities(id,user_id,provider_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
values('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','{"sub":"11111111-1111-4111-8111-111111111111","email":"organizador@example.test"}','email',now(),now(),now());
insert into public.organizers values('11111111-1111-4111-8111-111111111111','Organizador de prueba');
insert into public.players(id,name)
select ('22222222-2222-4222-8222-'||lpad(i::text,12,'0'))::uuid,name from unnest(array['Ana','Bruno','Camilo','Daniela','Esteban','Felipe','Gabriela','Hugo','Isabel','Julián','Karen','Luis','María','Nicolás','Olga','Pablo','Raquel','Sergio']) with ordinality as p(name,i);
-- Sin partidos automáticos: créalos desde la interfaz. Las pruebas crean y limpian los suyos.
insert into public.invitations(player_id,token_hash)
values('22222222-2222-4222-8222-000000000001',encode(extensions.digest('demo-invitacion-ana-solo-local-000000000000000000','sha256'),'hex'));
