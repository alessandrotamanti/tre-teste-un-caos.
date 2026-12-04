
-- TRE TESTE, UN CAOS — Supabase schema
create extension if not exists pgcrypto;

create table if not exists public.game_rooms (
 id uuid primary key default gen_random_uuid(),
 invite_code text not null unique,
 host_user_id uuid not null references auth.users(id) on delete cascade,
 current_round int not null default 1 check(current_round between 1 and 10),
 status text not null default 'waiting' check(status in ('waiting','playing','finished')),
 created_at timestamptz not null default now()
);
create table if not exists public.room_players (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references public.game_rooms(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 nickname text not null check(length(nickname) between 1 and 24),
 seat int not null check(seat between 1 and 3),
 is_host boolean not null default false,
 joined_at timestamptz not null default now(),
 unique(room_id,user_id), unique(room_id,seat)
);
create table if not exists public.game_rounds (
 room_id uuid not null references public.game_rooms(id) on delete cascade,
 round_no int not null check(round_no between 1 and 10),
 status text not null default 'open' check(status in ('open','revealed')),
 primary key(room_id,round_no)
);
create table if not exists public.game_answers (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references public.game_rooms(id) on delete cascade,
 round_no int not null,
 player_id uuid not null references public.room_players(id) on delete cascade,
 choice int not null check(choice between 1 and 4),
 reason text not null default '',
 created_at timestamptz not null default now(),
 unique(room_id,round_no,player_id),
 foreign key(room_id,round_no) references public.game_rounds(room_id,round_no) on delete cascade
);
create table if not exists public.game_predictions (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references public.game_rooms(id) on delete cascade,
 round_no int not null,
 guesser_id uuid not null references public.room_players(id) on delete cascade,
 target_player_id uuid not null references public.room_players(id) on delete cascade,
 choice int not null check(choice between 1 and 4),
 reason text not null default '',
 created_at timestamptz not null default now(),
 unique(room_id,round_no,guesser_id,target_player_id),
 check(guesser_id <> target_player_id),
 foreign key(room_id,round_no) references public.game_rounds(room_id,round_no) on delete cascade
);
create table if not exists public.player_scores (
 room_id uuid not null references public.game_rooms(id) on delete cascade,
 player_id uuid not null references public.room_players(id) on delete cascade,
 points int not null default 0,
 primary key(room_id,player_id)
);

alter table public.game_rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.game_rounds enable row level security;
alter table public.game_answers enable row level security;
alter table public.game_predictions enable row level security;
alter table public.player_scores enable row level security;

-- SECURITY DEFINER membership helpers prevent recursive RLS evaluation when
-- policies need to inspect room_players itself.
create or replace function public.is_room_member(p_room_id uuid)
returns boolean language sql stable security definer set search_path=public,auth as $$
 select exists(select 1 from public.room_players p where p.room_id=p_room_id and p.user_id=auth.uid())
$$;
create or replace function public.is_player_owner(p_player_id uuid)
returns boolean language sql stable security definer set search_path=public,auth as $$
 select exists(select 1 from public.room_players p where p.id=p_player_id and p.user_id=auth.uid())
$$;
revoke all on function public.is_room_member(uuid),public.is_player_owner(uuid) from public,anon;
grant execute on function public.is_room_member(uuid),public.is_player_owner(uuid) to authenticated;

-- Reads are restricted to authenticated room members. Secret answer/prediction rows
-- are visible only to their owner until the round is revealed.
create policy "members read rooms" on public.game_rooms for select to authenticated
 using (public.is_room_member(game_rooms.id));
create policy "members read players" on public.room_players for select to authenticated
 using (public.is_room_member(room_players.room_id));
create policy "members read rounds" on public.game_rounds for select to authenticated
 using (public.is_room_member(game_rounds.room_id));
create policy "own or revealed answers" on public.game_answers for select to authenticated
 using (
  public.is_player_owner(game_answers.player_id)
  or (select r.status from public.game_rounds r where r.room_id=game_answers.room_id and r.round_no=game_answers.round_no)='revealed'
 );
create policy "own or revealed predictions" on public.game_predictions for select to authenticated
 using (
  public.is_player_owner(game_predictions.guesser_id)
  or public.is_player_owner(game_predictions.target_player_id)
  or (select r.status from public.game_rounds r where r.room_id=game_predictions.room_id and r.round_no=game_predictions.round_no)='revealed'
 );
create policy "members read scores" on public.player_scores for select to authenticated
 using (public.is_room_member(player_scores.room_id));

-- All writes go through SECURITY DEFINER RPCs. No direct client writes.
revoke insert, update, delete on public.game_rooms,public.room_players,public.game_rounds,public.game_answers,public.game_predictions,public.player_scores from anon,authenticated;

create or replace function public.create_game_room(p_nickname text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_room public.game_rooms; v_player public.room_players;
begin
 if auth.uid() is null then raise exception 'Accedi per creare una stanza'; end if;
 if length(trim(p_nickname)) not between 1 and 24 then raise exception 'Inserisci un nickname da 1 a 24 caratteri'; end if;
 insert into game_rooms(invite_code,host_user_id) values(upper(substr(encode(gen_random_bytes(5),'hex'),1,6)),auth.uid()) returning * into v_room;
 insert into room_players(room_id,user_id,nickname,seat,is_host) values(v_room.id,auth.uid(),trim(p_nickname),1,true) returning * into v_player;
 insert into player_scores(room_id,player_id) values(v_room.id,v_player.id);
 for i in 1..10 loop insert into game_rounds(room_id,round_no) values(v_room.id,i); end loop;
 return jsonb_build_object('room_id',v_room.id,'player_id',v_player.id);
end $$;

create or replace function public.join_game_room(p_code text,p_nickname text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_room public.game_rooms; v_player public.room_players; v_seat int;
begin
 if auth.uid() is null then raise exception 'Accedi per entrare'; end if;
 if length(trim(p_nickname)) not between 1 and 24 then raise exception 'Inserisci un nickname da 1 a 24 caratteri'; end if;
 select * into v_room from game_rooms where invite_code=upper(trim(p_code)) for update;
 if not found then raise exception 'Codice stanza non valido'; end if;
 if v_room.status <> 'waiting' then
   select * into v_player from room_players where room_id=v_room.id and user_id=auth.uid();
   if found then return jsonb_build_object('room_id',v_room.id,'player_id',v_player.id); end if;
   raise exception 'Questa partita è già iniziata';
 end if;
 select * into v_player from room_players where room_id=v_room.id and user_id=auth.uid();
 if found then return jsonb_build_object('room_id',v_room.id,'player_id',v_player.id); end if;
 select coalesce(max(seat),0)+1 into v_seat from room_players where room_id=v_room.id;
 if v_seat>3 then raise exception 'La stanza è già piena'; end if;
 insert into room_players(room_id,user_id,nickname,seat) values(v_room.id,auth.uid(),trim(p_nickname),v_seat) returning * into v_player;
 insert into player_scores(room_id,player_id) values(v_room.id,v_player.id);
 if v_seat=3 then update game_rooms set status='playing' where id=v_room.id; end if;
 return jsonb_build_object('room_id',v_room.id,'player_id',v_player.id);
end $$;

create or replace function public.submit_game_answer(p_room_id uuid,p_round int,p_choice int,p_reason text default '')
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_room uuid; v_player uuid; v_round_status text; v_seat int; v_current_round int;
begin
 select p.room_id,p.id,p.seat into v_room,v_player,v_seat from room_players p where p.user_id=auth.uid() and p.room_id=p_room_id;
 if v_player is null then raise exception 'Non fai parte di questa stanza'; end if;
 select current_round into v_current_round from game_rooms where id=v_room;
 if p_round<>v_current_round then raise exception 'Questo non è il turno attivo'; end if;
 if p_round<10 and v_seat<>((p_round-1)%3)+1 then raise exception 'In questo turno risponde solo la protagonista'; end if;
 select status into v_round_status from game_rounds where room_id=v_room and round_no=p_round;
 if v_round_status is distinct from 'open' then raise exception 'Turno non disponibile'; end if;
 if exists(select 1 from game_answers where room_id=v_room and round_no=p_round and player_id=v_player) then raise exception 'Hai già inviato la risposta'; end if;
 insert into game_answers(room_id,round_no,player_id,choice,reason) values(v_room,p_round,v_player,p_choice,left(coalesce(p_reason,''),180));
end $$;

create or replace function public.submit_game_prediction(p_room_id uuid,p_round int,p_target_player uuid,p_choice int,p_reason text default '')
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_room uuid; v_guesser uuid; v_target_seat int; v_guesser_seat int; v_current_round int;
begin
 select p.room_id,p.id,p.seat into v_room,v_guesser,v_guesser_seat from room_players p where p.user_id=auth.uid() and p.room_id=p_room_id;
 select seat into v_target_seat from room_players where id=p_target_player and room_id=v_room;
 if v_guesser is null or v_target_seat is null then raise exception 'Giocatrice non valida'; end if;
 select current_round into v_current_round from game_rooms where id=v_room;
 if p_round<>v_current_round then raise exception 'Questo non è il turno attivo'; end if;
 if exists(select 1 from game_rounds where room_id=v_room and round_no=p_round and status='revealed') then raise exception 'Turno già rivelato'; end if;
 if p_round<10 and v_target_seat<>((p_round-1)%3)+1 then raise exception 'Non è la protagonista di questo turno'; end if;
 if p_round=10 and v_target_seat=v_guesser_seat then raise exception 'Non puoi prevedere te stessa'; end if;
 if exists(select 1 from game_predictions where room_id=v_room and round_no=p_round and guesser_id=v_guesser and target_player_id=p_target_player) then raise exception 'Previsione già inviata'; end if;
 insert into game_predictions(room_id,round_no,guesser_id,target_player_id,choice,reason) values(v_room,p_round,v_guesser,p_target_player,p_choice,left(coalesce(p_reason,''),180));
end $$;

create or replace function public.reveal_game_round(p_room_id uuid,p_round int)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_room uuid; v_host uuid; v_count int; v_required int; v_protagonist uuid;
begin
 select p.room_id into v_room from room_players p where p.user_id=auth.uid() and p.room_id=p_room_id;
 if v_room is null then raise exception 'Stanza non trovata'; end if;
 select host_user_id into v_host from game_rooms where id=v_room;
 if p_round<10 then
  select id into v_protagonist from room_players where room_id=v_room and seat=((p_round-1)%3)+1;
  if not exists(select 1 from room_players where id=v_protagonist and user_id=auth.uid()) then raise exception 'Solo la protagonista può rivelare questo turno'; end if;
  select count(*) into v_count from game_predictions where room_id=v_room and round_no=p_round and target_player_id=v_protagonist;
  if v_count<>2 or not exists(select 1 from game_answers where room_id=v_room and round_no=p_round and player_id=v_protagonist) then raise exception 'Servono la risposta della protagonista e due previsioni'; end if;
 else
  select count(*) into v_count from game_answers where room_id=v_room and round_no=10;
  select count(*) into v_required from game_predictions where room_id=v_room and round_no=10;
  if v_count<>3 or v_required<>6 then raise exception 'Servono tre risposte e sei previsioni'; end if;
 end if;
 update game_rounds set status='revealed' where room_id=v_room and round_no=p_round;
 -- Each exact prediction is worth 2 points. A matching written reason is intentionally
 -- not machine-scored; players can add the optional +1 manually after discussion.
 update player_scores s set points=points+2*(
  select count(*) from game_predictions g join game_answers a on a.room_id=g.room_id and a.round_no=g.round_no and a.player_id=g.target_player_id
  where g.room_id=v_room and g.round_no=p_round and g.guesser_id=s.player_id and g.choice=a.choice
 ) where s.room_id=v_room;
 -- Protagonist gets 1 when both predictions match; in round 10 each player gets 1
 -- for each of the two friends who correctly predicted them.
 if p_round<10 then
  update player_scores s set points=points+1 where s.room_id=v_room and s.player_id=v_protagonist
   and (select count(*) from game_predictions g join game_answers a on a.room_id=g.room_id and a.round_no=g.round_no and a.player_id=g.target_player_id where g.room_id=v_room and g.round_no=p_round and g.target_player_id=v_protagonist and g.choice=a.choice)=2;
 end if;
end $$;

create or replace function public.advance_game_round(p_room_id uuid)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_room uuid; v_round int; v_host uuid;
begin
 select p.room_id into v_room from room_players p where p.user_id=auth.uid() and p.room_id=p_room_id;
 select current_round,host_user_id into v_round,v_host from game_rooms where id=v_room;
 if not exists(select 1 from game_rounds where room_id=v_room and round_no=v_round and status='revealed') then raise exception 'Prima bisogna rivelare il turno'; end if;
 if v_round=10 then update game_rooms set status='finished' where id=v_room;
 else update game_rooms set current_round=v_round+1 where id=v_room; end if;
end $$;

grant execute on function public.create_game_room(text),public.join_game_room(text,text),public.submit_game_answer(int,int,text),public.submit_game_prediction(int,uuid,int,text),public.reveal_game_round(int),public.advance_game_round(p_room_id uuid) to authenticated;

-- Enable Supabase Realtime for room updates (safe to re-run).
do $$
declare t text;
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['game_rooms','room_players','game_rounds','game_answers','game_predictions','player_scores'] loop
   if not exists(
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename=t
   ) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;
