begin;

do $$ begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.web_push_subscriptions') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null then
    raise exception 'Good Vibes requires active staff membership checks and Web Push subscriptions.';
  end if;
end; $$;

create table public.good_vibes_messages (
  id text primary key check (id ~ '^gv-[0-9]{3,}$'),
  category text not null,
  message text not null check (length(message) between 1 and 400),
  daily_eligible boolean not null default false,
  time_of_day text not null default 'any',
  enabled boolean not null default true
);
alter table public.good_vibes_messages enable row level security;
revoke all on public.good_vibes_messages from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_messages to service_role;

insert into public.good_vibes_messages(id,category,message,daily_eligible,time_of_day,enabled) values
  ( 'gv-001', 'morning', 'Good morning, superstar! The office just got brighter.', true, 'morning', true ),
  ( 'gv-002', 'morning', 'Rise and shine! Your greatness has clocked in.', true, 'morning', true ),
  ( 'gv-003', 'morning', 'Fresh day, fresh energy. Yesterday''s stress is not invited.', true, 'morning', true ),
  ( 'gv-004', 'morning', 'May your ideas flow and your internet connection behave.', true, 'morning', true ),
  ( 'gv-005', 'morning', 'Look at you showing up again. That''s something to celebrate.', true, 'morning', true ),
  ( 'gv-006', 'morning', 'Good morning, fine human! Ready to make some magic?', true, 'morning', true ),
  ( 'gv-007', 'morning', 'Today''s assignment: be amazing without forgetting to enjoy yourself.', true, 'morning', true ),
  ( 'gv-008', 'morning', 'The world needed a little more of your energy today.', true, 'morning', true ),
  ( 'gv-009', 'morning', 'New day unlocked. Let''s make it a good one!', true, 'morning', true ),
  ( 'gv-010', 'morning', 'Good morning! May your meetings be short and your lunch be delicious.', true, 'morning', true ),
  ( 'gv-011', 'morning', 'Your smile is part of today''s dress code. Just kidding!', true, 'morning', true ),
  ( 'gv-012', 'morning', 'You have another opportunity to do something wonderful today.', true, 'morning', true ),
  ( 'gv-013', 'morning', 'Take a moment to appreciate how good you look this morning.', true, 'morning', true ),
  ( 'gv-014', 'morning', 'Welcome back, legend. Your workspace missed you.', true, 'morning', true ),
  ( 'gv-015', 'morning', 'Before the emails start flying, take a moment to enjoy your morning.', true, 'morning', true ),
  ( 'gv-016', 'nigerian_humour', 'Omo, you dey try. No let anybody tell you otherwise.', false, 'any', true ),
  ( 'gv-017', 'nigerian_humour', 'See as you fine today! Please don''t let work spoil the packaging.', false, 'any', true ),
  ( 'gv-018', 'nigerian_humour', 'Who gave you permission to look this serious?', false, 'any', true ),
  ( 'gv-019', 'nigerian_humour', 'Check your face. Are you working or calculating Nigeria''s economy?', false, 'any', true ),
  ( 'gv-020', 'nigerian_humour', 'Small enjoyment no dey kill person. Smile a little.', false, 'any', true ),
  ( 'gv-021', 'nigerian_humour', 'Relax your shoulders. You are not carrying the whole of Lagos.', false, 'any', true ),
  ( 'gv-022', 'nigerian_humour', 'Na work we come work, no be war.', false, 'any', true ),
  ( 'gv-023', 'nigerian_humour', 'If you hear gist, remember to finish your task first. Or at least try.', false, 'any', true ),
  ( 'gv-024', 'nigerian_humour', 'You deserve enjoyment, not just deliverables.', false, 'any', true ),
  ( 'gv-025', 'nigerian_humour', 'May your salary and your happiness increase together.', false, 'any', true ),
  ( 'gv-026', 'nigerian_humour', 'Imagine that credit alert sound. Beautiful, isn''t it?', false, 'any', true ),
  ( 'gv-027', 'nigerian_humour', 'Omo, who send us come adulthood?', false, 'any', true ),
  ( 'gv-028', 'nigerian_humour', 'Your village people have no power over today''s productivity.', false, 'any', true ),
  ( 'gv-029', 'nigerian_humour', 'Even if the deadline is serious, your face doesn''t have to be.', false, 'any', true ),
  ( 'gv-030', 'nigerian_humour', 'Abeg, smile. You look like someone just increased your transport fare.', false, 'any', true ),
  ( 'gv-031', 'movement', 'Stand up and dance for two seconds. Nobody is judging.', false, 'any', true ),
  ( 'gv-032', 'movement', 'Do a little chair dance. Professionalism will survive.', false, 'any', true ),
  ( 'gv-033', 'movement', 'Give us your best silent dance move.', false, 'any', true ),
  ( 'gv-034', 'movement', 'Pretend you''re entering a party for three seconds.', false, 'any', true ),
  ( 'gv-035', 'movement', 'Do your favourite victory pose.', false, 'any', true ),
  ( 'gv-036', 'movement', 'Wiggle your shoulders. That''s today''s unofficial office choreography.', false, 'any', true ),
  ( 'gv-037', 'movement', 'Give yourself a tiny round of applause.', false, 'any', true ),
  ( 'gv-038', 'movement', 'Tap your feet to an imaginary beat.', false, 'any', true ),
  ( 'gv-039', 'movement', 'Stretch your arms like you just won an award.', false, 'any', true ),
  ( 'gv-040', 'movement', 'Do a gentle head nod like your favourite song just came on.', false, 'any', true ),
  ( 'gv-041', 'movement', 'Two seconds of dancing could be exactly what your day needs.', false, 'any', true ),
  ( 'gv-042', 'movement', 'Make up a dance move and give it a dramatic name.', false, 'any', true ),
  ( 'gv-043', 'movement', 'If your chair could dance, what song would it choose?', false, 'any', true ),
  ( 'gv-044', 'movement', 'Take a comfortable stretch break. You''ve earned it.', false, 'any', true ),
  ( 'gv-045', 'movement', 'Imagine you''re walking onto a stage to receive a standing ovation.', false, 'any', true ),
  ( 'gv-046', 'smile', 'Look at a colleague and smile. No explanation necessary.', false, 'any', true ),
  ( 'gv-047', 'smile', 'Think about the funniest thing you''ve heard this week.', false, 'any', true ),
  ( 'gv-048', 'smile', 'Give yourself your best smile in the nearest mirror.', false, 'any', true ),
  ( 'gv-049', 'smile', 'Imagine someone just transferred ₦1 million to your account.', false, 'any', true ),
  ( 'gv-050', 'smile', 'Smile like your weekend has officially started.', false, 'any', true ),
  ( 'gv-051', 'smile', 'Try smiling for five seconds. See what happens.', false, 'any', true ),
  ( 'gv-052', 'smile', 'Make your colleague laugh without saying a word, if they''re free.', false, 'any', true ),
  ( 'gv-053', 'smile', 'Think about your favourite childhood memory.', false, 'any', true ),
  ( 'gv-054', 'smile', 'Imagine somebody just told you that lunch is free today.', false, 'any', true ),
  ( 'gv-055', 'smile', 'Smile like you just received unexpected good news.', false, 'any', true ),
  ( 'gv-056', 'smile', 'Send a smiling emoji to someone you appreciate.', false, 'any', true ),
  ( 'gv-057', 'smile', 'Find something around you that makes you happy.', false, 'any', true ),
  ( 'gv-058', 'smile', 'That beautiful smile deserves more screen time than your laptop.', false, 'any', true ),
  ( 'gv-059', 'smile', 'You have received one complimentary smile from EBA Hub.', false, 'any', true ),
  ( 'gv-060', 'smile', 'Your smile might be the best thing someone sees today.', false, 'any', true ),
  ( 'gv-061', 'team_bonding', 'Tell a colleague something nice about them.', false, 'any', true ),
  ( 'gv-062', 'team_bonding', 'Give someone a thumbs-up for absolutely no reason.', false, 'any', true ),
  ( 'gv-063', 'team_bonding', 'Ask your work bestie how their day is going.', false, 'any', true ),
  ( 'gv-064', 'team_bonding', 'Appreciate someone whose work often goes unnoticed.', false, 'any', true ),
  ( 'gv-065', 'team_bonding', 'Share a funny meme with a willing colleague.', false, 'any', true ),
  ( 'gv-066', 'team_bonding', 'Tell someone, "You''re doing a great job."', false, 'any', true ),
  ( 'gv-067', 'team_bonding', 'Thank a teammate for something they helped you with.', false, 'any', true ),
  ( 'gv-068', 'team_bonding', 'Ask a colleague what song describes their mood today.', false, 'any', true ),
  ( 'gv-069', 'team_bonding', 'Find out someone''s favourite Nigerian meal.', false, 'any', true ),
  ( 'gv-070', 'team_bonding', 'Celebrate a teammate''s small achievement.', false, 'any', true ),
  ( 'gv-071', 'team_bonding', 'Give a colleague a genuine compliment.', false, 'any', true ),
  ( 'gv-072', 'team_bonding', 'Tell someone what you admire about their work.', false, 'any', true ),
  ( 'gv-073', 'team_bonding', 'Check in on the quiet person in your department.', false, 'any', true ),
  ( 'gv-074', 'team_bonding', 'Give a voluntary high-five to someone nearby.', false, 'any', true ),
  ( 'gv-075', 'team_bonding', 'Good teams are built with little moments of kindness.', false, 'any', true ),
  ( 'gv-076', 'encouragement', 'You are capable of amazing things.', true, 'any', true ),
  ( 'gv-077', 'encouragement', 'You don''t have to be perfect to be valuable.', true, 'any', true ),
  ( 'gv-078', 'encouragement', 'Your effort matters, even when nobody mentions it.', true, 'any', true ),
  ( 'gv-079', 'encouragement', 'You''re growing more than you realise.', true, 'any', true ),
  ( 'gv-080', 'encouragement', 'Your ideas deserve to be heard.', true, 'any', true ),
  ( 'gv-081', 'encouragement', 'You bring something unique to this team.', true, 'any', true ),
  ( 'gv-082', 'encouragement', 'Be proud of the progress you''ve made.', true, 'any', true ),
  ( 'gv-083', 'encouragement', 'Small wins are still wins.', true, 'any', true ),
  ( 'gv-084', 'encouragement', 'Your creativity is a gift.', true, 'any', true ),
  ( 'gv-085', 'encouragement', 'You are allowed to have an imperfect day.', true, 'any', true ),
  ( 'gv-086', 'encouragement', 'You are more than your to-do list.', true, 'any', true ),
  ( 'gv-087', 'encouragement', 'Give yourself the same kindness you give others.', true, 'any', true ),
  ( 'gv-088', 'encouragement', 'You are doing better than you think.', true, 'any', true ),
  ( 'gv-089', 'encouragement', 'Every effort is a step forward.', true, 'any', true ),
  ( 'gv-090', 'encouragement', 'The world is lucky to have your kind of energy.', true, 'any', true ),
  ( 'gv-091', 'office_humour', 'Your keyboard called. It says you''ve been pressing its buttons all day.', false, 'any', true ),
  ( 'gv-092', 'office_humour', 'Your chair deserves Employee of the Month for its outstanding support.', false, 'any', true ),
  ( 'gv-093', 'office_humour', 'Your cursor has probably travelled more kilometres than you today.', false, 'any', true ),
  ( 'gv-094', 'office_humour', 'Somewhere, a spreadsheet is waiting to cause unnecessary drama.', false, 'any', true ),
  ( 'gv-095', 'office_humour', 'Today is a good day to pretend you understand why printers behave like that.', false, 'any', true ),
  ( 'gv-096', 'office_humour', 'Your laptop fan sounds like it''s preparing for takeoff.', false, 'any', true ),
  ( 'gv-097', 'office_humour', 'Some emails really could have been a thumbs-up emoji.', false, 'any', true ),
  ( 'gv-098', 'office_humour', 'If overthinking were an Olympic sport, some of us would have gold medals.', false, 'any', true ),
  ( 'gv-099', 'office_humour', 'You opened your laptop to do one thing. How many tabs do you have now?', false, 'any', true ),
  ( 'gv-100', 'office_humour', 'Don''t worry. Your lunch is thinking about you too.', false, 'any', true ),
  ( 'gv-101', 'office_humour', 'Your coffee believes in you. Your Wi-Fi is still deciding.', false, 'any', true ),
  ( 'gv-102', 'office_humour', 'The only thing standing between you and happiness might be a plate of jollof.', false, 'any', true ),
  ( 'gv-103', 'office_humour', 'Your mouse has worked overtime. Somebody give it a promotion.', false, 'any', true ),
  ( 'gv-104', 'office_humour', 'Adulting should come with a user manual and free snacks.', false, 'any', true ),
  ( 'gv-105', 'office_humour', 'Breaking news: you are still fabulous despite today''s workload.', false, 'any', true ),
  ( 'gv-106', 'relaxation', 'Relax your jaw. You might be clenching it without realising.', false, 'any', true ),
  ( 'gv-107', 'relaxation', 'Let your shoulders drop for a moment.', false, 'any', true ),
  ( 'gv-108', 'relaxation', 'Take a slow breath and enjoy the quiet.', false, 'any', true ),
  ( 'gv-109', 'relaxation', 'Give your eyes a short break from the screen.', false, 'any', true ),
  ( 'gv-110', 'relaxation', 'Take a sip of water. Your body appreciates you.', false, 'any', true ),
  ( 'gv-111', 'relaxation', 'Think of somewhere peaceful you''d love to visit.', false, 'any', true ),
  ( 'gv-112', 'relaxation', 'Take ten seconds to simply exist.', false, 'any', true ),
  ( 'gv-113', 'relaxation', 'Stretch gently if you feel comfortable.', false, 'any', true ),
  ( 'gv-114', 'relaxation', 'Not every minute has to be filled with activity.', false, 'any', true ),
  ( 'gv-115', 'relaxation', 'Give your mind a brief holiday.', false, 'any', true ),
  ( 'gv-116', 'relaxation', 'Take a moment to notice something good about today.', false, 'any', true ),
  ( 'gv-117', 'relaxation', 'You can pause without feeling guilty.', false, 'any', true ),
  ( 'gv-118', 'relaxation', 'Look out of the window if you have one nearby.', false, 'any', true ),
  ( 'gv-119', 'relaxation', 'Imagine the sound of gentle rainfall while you''re somewhere comfortable.', false, 'any', true ),
  ( 'gv-120', 'relaxation', 'A little rest can be a beautiful thing.', false, 'any', true ),
  ( 'gv-121', 'creativity', 'If today were a movie, what would its title be?', false, 'any', true ),
  ( 'gv-122', 'creativity', 'Give your current mood a funny nickname.', false, 'any', true ),
  ( 'gv-123', 'creativity', 'Describe your workday using only three emojis.', false, 'any', true ),
  ( 'gv-124', 'creativity', 'If your department had a superhero name, what would it be?', false, 'any', true ),
  ( 'gv-125', 'creativity', 'What would your theme song be if you entered the office in slow motion?', false, 'any', true ),
  ( 'gv-126', 'creativity', 'Imagine your laptop could talk. What would it say about you?', false, 'any', true ),
  ( 'gv-127', 'creativity', 'Invent a ridiculous name for your favourite snack.', false, 'any', true ),
  ( 'gv-128', 'creativity', 'Pick a colour that represents your mood today.', false, 'any', true ),
  ( 'gv-129', 'creativity', 'What would you name a pet that lived in the office?', false, 'any', true ),
  ( 'gv-130', 'creativity', 'Draw a tiny smiley face somewhere appropriate.', false, 'any', true ),
  ( 'gv-131', 'creativity', 'Think of the funniest team name you can invent.', false, 'any', true ),
  ( 'gv-132', 'creativity', 'If today came with a soundtrack, which song would be playing?', false, 'any', true ),
  ( 'gv-133', 'creativity', 'Imagine your work tools coming alive like cartoon characters.', false, 'any', true ),
  ( 'gv-134', 'creativity', 'What is the most dramatic way you could announce that lunch is ready?', false, 'any', true ),
  ( 'gv-135', 'creativity', 'If you could teleport anywhere for lunch, where would you go?', false, 'any', true ),
  ( 'gv-136', 'afternoon_closing', 'How''s the energy? Sending you a little extra sunshine.', false, 'afternoon', true ),
  ( 'gv-137', 'afternoon_closing', 'You''ve made it this far today. Look at you!', false, 'afternoon', true ),
  ( 'gv-138', 'afternoon_closing', 'Afternoon slump? Time for a little kindness toward yourself.', false, 'afternoon', true ),
  ( 'gv-139', 'afternoon_closing', 'Your future self appreciates the effort you''re putting in.', false, 'afternoon', true ),
  ( 'gv-140', 'afternoon_closing', 'The day is moving, and so are you.', false, 'afternoon', true ),
  ( 'gv-141', 'afternoon_closing', 'Take a moment to celebrate something you accomplished today.', false, 'afternoon', true ),
  ( 'gv-142', 'afternoon_closing', 'Hope something unexpectedly wonderful happens before you leave.', false, 'afternoon', true ),
  ( 'gv-143', 'afternoon_closing', 'Leave some energy for the things you love outside work.', false, 'afternoon', true ),
  ( 'gv-144', 'afternoon_closing', 'Whatever you didn''t finish today doesn''t erase what you achieved.', false, 'afternoon', true ),
  ( 'gv-145', 'afternoon_closing', 'Work is important, but so is your peace of mind.', false, 'afternoon', true ),
  ( 'gv-146', 'afternoon_closing', 'May your journey home be peaceful and your dinner be sweet.', false, 'afternoon', true ),
  ( 'gv-147', 'afternoon_closing', 'You showed up, you tried, and that counts.', false, 'afternoon', true ),
  ( 'gv-148', 'afternoon_closing', 'Another day, another chapter of your success story.', false, 'afternoon', true ),
  ( 'gv-149', 'afternoon_closing', 'Remember to enjoy your evening. You''ve earned it.', false, 'afternoon', true ),
  ( 'gv-150', 'afternoon_closing', 'EBA Hub is proud of you. See you on your next adventure!', false, 'afternoon', true ),
  ( 'gv-151', 'nigerian_humour', 'Abeg, who ordered all this greatness?', false, 'any', true ),
  ( 'gv-152', 'nigerian_humour', 'If stress comes looking for you, tell it you''re not available.', false, 'any', true ),
  ( 'gv-153', 'nigerian_humour', 'You too fine to carry deadline for face.', false, 'any', true ),
  ( 'gv-154', 'nigerian_humour', 'Today, may your blessings arrive without network issues.', false, 'any', true ),
  ( 'gv-155', 'nigerian_humour', 'Even your ancestors would be proud of your multitasking.', false, 'any', true ),
  ( 'gv-156', 'nigerian_humour', 'Omo, see productivity with premium packaging!', false, 'any', true ),
  ( 'gv-157', 'nigerian_humour', 'Somewhere, a plate of jollof is waiting to change your life.', false, 'any', true ),
  ( 'gv-158', 'nigerian_humour', 'No let one spreadsheet spoil your enjoyment.', false, 'any', true ),
  ( 'gv-159', 'nigerian_humour', 'You are somebody''s favourite colleague. Behave accordingly.', false, 'any', true ),
  ( 'gv-160', 'nigerian_humour', 'Your happiness no need approval from management.', false, 'any', true ),
  ( 'gv-161', 'creativity', 'Pretend you''re a celebrity for the next three seconds.', false, 'any', true ),
  ( 'gv-162', 'creativity', 'Give yourself an imaginary trophy.', false, 'any', true ),
  ( 'gv-163', 'creativity', 'Make the funniest facial expression you can.', false, 'any', true ),
  ( 'gv-164', 'creativity', 'Think of a song that would make everyone dance.', false, 'any', true ),
  ( 'gv-165', 'creativity', 'Give yourself a new superhero name.', false, 'any', true ),
  ( 'gv-166', 'creativity', 'Imagine your desk is a five-star hotel.', false, 'any', true ),
  ( 'gv-167', 'creativity', 'Say something encouraging to yourself.', false, 'any', true ),
  ( 'gv-168', 'creativity', 'Think of a joke that always makes you laugh.', false, 'any', true ),
  ( 'gv-169', 'creativity', 'Make a heart shape with your hands.', false, 'any', true ),
  ( 'gv-170', 'creativity', 'Do your best imaginary microphone performance.', false, 'any', true ),
  ( 'gv-171', 'encouragement', 'Someone is glad you showed up today.', true, 'any', true ),
  ( 'gv-172', 'encouragement', 'Your kindness never goes out of style.', true, 'any', true ),
  ( 'gv-173', 'encouragement', 'You deserve unexpected good news.', true, 'any', true ),
  ( 'gv-174', 'encouragement', 'May today surprise you in beautiful ways.', true, 'any', true ),
  ( 'gv-175', 'encouragement', 'You''re somebody''s reason to smile.', true, 'any', true ),
  ( 'gv-176', 'encouragement', 'Sending you extra good energy today.', true, 'any', true ),
  ( 'gv-177', 'encouragement', 'Your presence makes a difference.', true, 'any', true ),
  ( 'gv-178', 'encouragement', 'Never underestimate the power of your little efforts.', true, 'any', true ),
  ( 'gv-179', 'encouragement', 'You deserve happiness without having to earn it.', true, 'any', true ),
  ( 'gv-180', 'encouragement', 'Here''s a little sunshine, delivered directly to your screen.', true, 'any', true ),
  ( 'gv-181', 'office_humour', 'Congratulations! You''ve been promoted to Chief Enjoyment Officer for five seconds.', false, 'any', true ),
  ( 'gv-182', 'office_humour', 'Your laptop needs rest too, but it refuses to admit it.', false, 'any', true ),
  ( 'gv-183', 'office_humour', 'If meetings earned reward points, we''d all be enjoying luxury holidays.', false, 'any', true ),
  ( 'gv-184', 'office_humour', 'Your keyboard knows all your secrets.', false, 'any', true ),
  ( 'gv-185', 'office_humour', 'Today''s plot twist: everything goes smoothly.', false, 'any', true ),
  ( 'gv-186', 'office_humour', 'Somebody tell the printer we''re not its enemies.', false, 'any', true ),
  ( 'gv-187', 'office_humour', 'Your workspace called. It says you''re its favourite person.', false, 'any', true ),
  ( 'gv-188', 'office_humour', 'May nobody send you an email that begins with "Quick one" and ends with ten tasks.', false, 'any', true ),
  ( 'gv-189', 'office_humour', 'Your imaginary personal assistant recommends a smile.', false, 'any', true ),
  ( 'gv-190', 'office_humour', 'You''ve unlocked the legendary achievement: Showing Up Again.', false, 'any', true ),
  ( 'gv-191', 'encouragement', 'Here''s your unexpected reminder that you''re awesome.', true, 'any', true ),
  ( 'gv-192', 'encouragement', 'Somewhere in your future, you''re celebrating something wonderful.', true, 'any', true ),
  ( 'gv-193', 'encouragement', 'Your story is still getting better.', true, 'any', true ),
  ( 'gv-194', 'encouragement', 'Go easy on yourself. You''re learning as you go.', true, 'any', true ),
  ( 'gv-195', 'encouragement', 'You have survived 100% of your difficult days so far.', true, 'any', true ),
  ( 'gv-196', 'encouragement', 'Take a moment to appreciate the person you''re becoming.', true, 'any', true ),
  ( 'gv-197', 'encouragement', 'May your afternoon bring more laughter than emails.', true, 'afternoon', true ),
  ( 'gv-198', 'encouragement', 'Good things can happen on ordinary days too.', true, 'any', true ),
  ( 'gv-199', 'encouragement', 'Don''t forget to make room for joy.', true, 'any', true ),
  ( 'gv-200', 'encouragement', 'Special delivery from EBA Hub: good vibes, positive energy and a virtual hug. 💚', true, 'any', true )
on conflict(id) do update set category=excluded.category,message=excluded.message,daily_eligible=excluded.daily_eligible,time_of_day=excluded.time_of_day,enabled=excluded.enabled;

create table public.good_vibes_settings (
  singleton boolean primary key default true check(singleton),
  first_delay_minutes integer not null default 10 check(first_delay_minutes between 1 and 240),
  second_delay_minutes integer not null default 50 check(second_delay_minutes between 10 and 360),
  followup_min_minutes integer not null default 100 check(followup_min_minutes between 30 and 360),
  followup_max_minutes integer not null default 180 check(followup_max_minutes between followup_min_minutes and 720),
  work_start time not null default time '09:00',
  work_end time not null default time '17:00',
  max_daily_notifications integer not null default 4 check(max_daily_notifications between 1 and 12),
  updated_at timestamptz not null default now(),
  check(work_end>work_start)
);
insert into public.good_vibes_settings(singleton) values(true);
alter table public.good_vibes_settings enable row level security;
revoke all on public.good_vibes_settings from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_settings to service_role;

create table public.good_vibes_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.good_vibes_preferences enable row level security;
revoke all on public.good_vibes_preferences from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_preferences to service_role;

create table public.good_vibes_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  message_day date,
  daily_message_id text references public.good_vibes_messages(id),
  daily_cursor integer not null default 0 check(daily_cursor>=0),
  daily_morning_cycle integer not null default 0 check(daily_morning_cycle>=0),
  daily_afternoon_cycle integer not null default 0 check(daily_afternoon_cycle>=0),
  push_cursor integer not null default 0 check(push_cursor>=0),
  daily_cycle integer not null default 0 check(daily_cycle>=0),
  push_cycle integer not null default 0 check(push_cycle>=0),
  push_morning_cycle integer not null default 0 check(push_morning_cycle>=0),
  push_afternoon_cycle integer not null default 0 check(push_afternoon_cycle>=0),
  schedule_day date,
  next_delivery_at timestamptz,
  deliveries_today integer not null default 0 check(deliveries_today>=0),
  sequence bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.good_vibes_state enable row level security;
revoke all on public.good_vibes_state from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_state to service_role;

create table public.good_vibes_message_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check(channel in ('daily','push')),
  period text not null default 'any' check(period in ('any','morning','afternoon')),
  cycle integer not null check(cycle>=0),
  message_id text not null references public.good_vibes_messages(id),
  used_at timestamptz not null default now(),
  primary key(user_id,channel,period,cycle,message_id)
);
alter table public.good_vibes_message_usage enable row level security;
revoke all on public.good_vibes_message_usage from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_message_usage to service_role;

create table public.good_vibes_push_outbox (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions(id) on delete cascade,
  sequence bigint not null,
  scheduled_day date not null default (now() at time zone 'Africa/Lagos')::date,
  message_id text not null references public.good_vibes_messages(id),
  body text not null,
  status text not null default 'pending' check(status in ('pending','leased','sent','dead','skipped')),
  attempts integer not null default 0 check(attempts>=0),
  available_at timestamptz not null default now(),
  locked_until timestamptz,
  claim_token uuid,
  sent_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  unique(recipient_id,sequence),
  check((status='leased' and locked_until is not null and claim_token is not null) or (status<>'leased' and locked_until is null and claim_token is null))
);
create index good_vibes_push_due_idx on public.good_vibes_push_outbox(available_at,id) where status in ('pending','leased');
alter table public.good_vibes_push_outbox enable row level security;
revoke all on public.good_vibes_push_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.good_vibes_push_outbox to service_role;
grant usage,select on sequence public.good_vibes_push_outbox_id_seq to service_role;

create function eba_private.good_vibes_next_work_time(p_target timestamptz)
returns timestamptz language plpgsql stable security definer set search_path=''
as $$
declare c public.good_vibes_settings%rowtype; local_target timestamp; day_target date;
begin
  select * into c from public.good_vibes_settings where singleton;
  local_target:=p_target at time zone 'Africa/Lagos'; day_target:=local_target::date;
  if extract(isodow from day_target)<6 and local_target::time>=c.work_start and local_target::time<c.work_end then return p_target; end if;
  if local_target::time>=c.work_end then day_target:=day_target+1; end if;
  while extract(isodow from day_target)>5 loop day_target:=day_target+1; end loop;
  return (day_target+c.work_start) at time zone 'Africa/Lagos';
end; $$;
revoke all on function eba_private.good_vibes_next_work_time(timestamptz) from public,anon,authenticated,service_role;

create function public.good_vibes_dashboard_entry()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); today date:=(now() at time zone 'Africa/Lagos')::date; s public.good_vibes_state%rowtype;
  c public.good_vibes_settings%rowtype; selected public.good_vibes_messages%rowtype; total integer; first_entry boolean:=false; period text; v_period text; v_cycle integer; v_specific boolean;
begin
  if u is null or not eba_private.connect_is_active(u) then raise insufficient_privilege; end if;
  insert into public.good_vibes_state(user_id) values(u) on conflict(user_id) do nothing;
  select * into s from public.good_vibes_state where user_id=u for update;
  insert into public.good_vibes_preferences(user_id) values(u) on conflict(user_id) do nothing;
  if s.message_day is distinct from today then
    first_entry:=true;
    period:=case when (now() at time zone 'Africa/Lagos')::time<time '12:00' then 'morning' else 'afternoon' end;
    v_period:=period;
    select count(*) into total from public.good_vibes_messages where enabled and daily_eligible and time_of_day in ('any',period);
    v_specific:=total>0;
    if not v_specific then select count(*) into total from public.good_vibes_messages where enabled and daily_eligible; end if;
    if total=0 then return jsonb_build_object('message',null,'date',today,'show',false); end if;
    v_cycle:=case when period='morning' then s.daily_morning_cycle else s.daily_afternoon_cycle end;
    select * into selected from public.good_vibes_messages m where enabled and daily_eligible and (not v_specific or time_of_day in ('any',period))
      and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=u and h.channel='daily' and h.period=v_period and h.cycle=v_cycle and h.message_id=m.id)
      order by md5(u::text||':'||v_cycle::text||':'||id) limit 1;
    if selected.id is null then
      v_cycle:=v_cycle+1;
      select * into selected from public.good_vibes_messages m where enabled and daily_eligible and (not v_specific or time_of_day in ('any',period))
        order by md5(u::text||':'||v_cycle::text||':'||id) limit 1;
    end if;
    insert into public.good_vibes_message_usage(user_id,channel,period,cycle,message_id) values(u,'daily',period,v_cycle,selected.id) on conflict do nothing;
    update public.good_vibes_state set message_day=today,daily_message_id=selected.id,daily_cursor=daily_cursor+1,
      daily_morning_cycle=case when period='morning' then v_cycle else daily_morning_cycle end,
      daily_afternoon_cycle=case when period='afternoon' then v_cycle else daily_afternoon_cycle end,
      daily_cycle=v_cycle,
      schedule_day=today,deliveries_today=0,updated_at=now() where user_id=u returning * into s;
    select * into c from public.good_vibes_settings where singleton;
     update public.good_vibes_state set next_delivery_at=case
       when (eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes)) at time zone 'Africa/Lagos')::date=today
       then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes)) else null end where user_id=u;
  end if;
  select * into selected from public.good_vibes_messages where id=s.daily_message_id;
  return jsonb_build_object('message',selected.message,'category',selected.category,'date',today,'show',first_entry);
end; $$;
revoke all on function public.good_vibes_dashboard_entry() from public,anon;
grant execute on function public.good_vibes_dashboard_entry() to authenticated;

create function public.good_vibes_get_preference()
returns boolean language plpgsql security definer set search_path=''
as $$ declare u uuid:=auth.uid(); v boolean;
begin
  if u is null or not eba_private.connect_is_active(u) then raise insufficient_privilege; end if;
  insert into public.good_vibes_preferences(user_id) values(u) on conflict(user_id) do nothing;
  select muted into v from public.good_vibes_preferences where user_id=u; return v;
end; $$;
revoke all on function public.good_vibes_get_preference() from public,anon;
grant execute on function public.good_vibes_get_preference() to authenticated;

create function public.good_vibes_get_settings()
returns jsonb language plpgsql security definer set search_path=''
as $$ declare u uuid:=auth.uid(); result jsonb;
begin
  if u is null or not eba_private.connect_is_active(u) or not exists(select 1 from public.staff_memberships m where m.user_id=u and m.status='active' and m.role in('ceo','admin')) then raise insufficient_privilege; end if;
  select jsonb_build_object('firstDelay',first_delay_minutes,'secondDelay',second_delay_minutes,
    'followupMin',followup_min_minutes,'followupMax',followup_max_minutes,'workStart',to_char(work_start,'HH24:MI'),
    'workEnd',to_char(work_end,'HH24:MI'),'maxDaily',max_daily_notifications)
    into result from public.good_vibes_settings where singleton;
  return result;
end; $$;
revoke all on function public.good_vibes_get_settings() from public,anon;
grant execute on function public.good_vibes_get_settings() to authenticated;

create function public.good_vibes_set_settings(p_first_delay integer,p_second_delay integer,p_followup_min integer,p_followup_max integer,p_work_start time,p_work_end time)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare u uuid:=auth.uid(); result jsonb;
begin
  if u is null or not eba_private.connect_is_active(u) or not exists(select 1 from public.staff_memberships m where m.user_id=u and m.status='active' and m.role in('ceo','admin')) then raise insufficient_privilege; end if;
  if p_first_delay not between 1 and 240 or p_second_delay not between 10 and 360
    or p_followup_min not between 30 and 360 or p_followup_max not between p_followup_min and 720
    or p_work_start is null or p_work_end is null or p_work_end<=p_work_start then raise check_violation; end if;
  update public.good_vibes_settings set first_delay_minutes=p_first_delay,second_delay_minutes=p_second_delay,
    followup_min_minutes=p_followup_min,followup_max_minutes=p_followup_max,work_start=p_work_start,work_end=p_work_end,updated_at=now()
    where singleton returning jsonb_build_object('firstDelay',first_delay_minutes,'secondDelay',second_delay_minutes,
      'followupMin',followup_min_minutes,'followupMax',followup_max_minutes,'workStart',to_char(work_start,'HH24:MI'),
      'workEnd',to_char(work_end,'HH24:MI'),'maxDaily',max_daily_notifications) into result;
  return result;
end; $$;
revoke all on function public.good_vibes_set_settings(integer,integer,integer,integer,time,time) from public,anon;
grant execute on function public.good_vibes_set_settings(integer,integer,integer,integer,time,time) to authenticated;

create function public.good_vibes_set_muted(p_muted boolean)
returns boolean language plpgsql security definer set search_path=''
as $$ declare u uuid:=auth.uid(); c public.good_vibes_settings%rowtype; today date:=(now() at time zone 'Africa/Lagos')::date;
begin
  if u is null or p_muted is null or not eba_private.connect_is_active(u) then raise insufficient_privilege; end if;
  insert into public.good_vibes_state(user_id) values(u) on conflict(user_id) do nothing;
  perform 1 from public.good_vibes_state where user_id=u for update;
  insert into public.good_vibes_preferences(user_id,muted) values(u,p_muted)
    on conflict(user_id) do update set muted=excluded.muted,updated_at=now();
  select * into c from public.good_vibes_settings where singleton;
  if p_muted then
    update public.good_vibes_state set next_delivery_at=null,updated_at=now() where user_id=u;
    update public.good_vibes_push_outbox set status='skipped',locked_until=null,claim_token=null
      where recipient_id=u and status in('pending','leased');
  else
    update public.good_vibes_state set schedule_day=today,
      deliveries_today=case when schedule_day is distinct from today then 0 else deliveries_today end,
      next_delivery_at=case when schedule_day=today and deliveries_today>=c.max_daily_notifications then null
        when schedule_day is distinct from today or next_delivery_at is null then case
          when (eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when schedule_day is distinct from today then c.first_delay_minutes
            when deliveries_today=0 then c.first_delay_minutes
            when deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end)) at time zone 'Africa/Lagos')::date=today
          then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when schedule_day is distinct from today then c.first_delay_minutes
            when deliveries_today=0 then c.first_delay_minutes
            when deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end)) else null end
        else next_delivery_at end,
      updated_at=now() where user_id=u;
  end if;
  return p_muted;
end; $$;
revoke all on function public.good_vibes_set_muted(boolean) from public,anon;
grant execute on function public.good_vibes_set_muted(boolean) to authenticated;

create function public.good_vibes_schedule_due(batch_size integer default 100)
returns integer language plpgsql security definer set search_path=''
as $$
declare c public.good_vibes_settings%rowtype; r record; selected public.good_vibes_messages%rowtype; total integer; made integer:=0; now_lagos timestamp;
  next_due timestamptz; gap integer; daily date:=(now() at time zone 'Africa/Lagos')::date; period text; v_period text; v_cycle integer; v_specific boolean;
begin
  if auth.role()<>'service_role' or batch_size<1 or batch_size>500 then raise insufficient_privilege; end if;
  select * into c from public.good_vibes_settings where singleton;
  now_lagos:=now() at time zone 'Africa/Lagos';
  update public.good_vibes_state set schedule_day=daily,deliveries_today=0,next_delivery_at=null,
    updated_at=now() where schedule_day is distinct from daily and exists(
      select 1 from public.good_vibes_preferences p where p.user_id=good_vibes_state.user_id and not p.muted);
  for r in select s.* from public.good_vibes_state s join public.good_vibes_preferences p on p.user_id=s.user_id and not p.muted
      where s.next_delivery_at<=now() and s.deliveries_today<c.max_daily_notifications
        and s.schedule_day=daily
        and eba_private.connect_is_active(s.user_id)
        and exists(select 1 from public.web_push_subscriptions sub where sub.user_id=s.user_id)
        and not exists(select 1 from public.good_vibes_push_outbox q where q.recipient_id=s.user_id and q.status in('pending','leased'))
      order by s.next_delivery_at for update of s skip locked limit batch_size
  loop
    if extract(isodow from now_lagos::date)>5 or now_lagos::time<c.work_start or now_lagos::time>=c.work_end then
      update public.good_vibes_state set schedule_day=daily,next_delivery_at=null,updated_at=now() where user_id=r.user_id;
      continue;
    end if;
    select count(*) into total from public.good_vibes_messages where enabled;
    if total=0 then update public.good_vibes_state set next_delivery_at=null where user_id=r.user_id; continue; end if;
    period:=case when now_lagos::time<time '12:00' then 'morning' else 'afternoon' end;
    v_period:=period;
    select count(*) into total from public.good_vibes_messages where enabled and time_of_day in ('any',period);
    v_specific:=total>0;
    if not v_specific then select count(*) into total from public.good_vibes_messages where enabled; end if;
    v_cycle:=case when period='morning' then r.push_morning_cycle else r.push_afternoon_cycle end;
    select * into selected from public.good_vibes_messages m where enabled and (not v_specific or time_of_day in ('any',period))
      and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=r.user_id and h.channel='push' and h.period=v_period and h.cycle=v_cycle and h.message_id=m.id)
      order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    if selected.id is null then
      v_cycle:=v_cycle+1;
      select * into selected from public.good_vibes_messages m where enabled and (not v_specific or time_of_day in ('any',period))
        order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    end if;
    insert into public.good_vibes_push_outbox(recipient_id,subscription_id,sequence,scheduled_day,message_id,body)
      select r.user_id,sub.id,r.sequence+1,daily,selected.id,'Optional: '||selected.message from public.web_push_subscriptions sub
      where sub.user_id=r.user_id and eba_private.connect_is_active(r.user_id)
      order by sub.updated_at desc limit 1 on conflict(recipient_id,sequence) do nothing;
    if not found then continue; end if;
    insert into public.good_vibes_message_usage(user_id,channel,period,cycle,message_id) values(r.user_id,'push',period,v_cycle,selected.id) on conflict do nothing;
    update public.good_vibes_state set push_cursor=push_cursor+1,
      push_morning_cycle=case when period='morning' then v_cycle else push_morning_cycle end,
      push_afternoon_cycle=case when period='afternoon' then v_cycle else push_afternoon_cycle end,
      sequence=sequence+1,deliveries_today=deliveries_today+1,
      next_delivery_at=case when deliveries_today+1>=c.max_daily_notifications then null else
        case when (eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when deliveries_today=0 then c.second_delay_minutes
          else c.followup_min_minutes+mod(abs(hashtext(r.user_id::text||':'||(sequence+1)::text)::bigint),
          (c.followup_max_minutes-c.followup_min_minutes+1)::bigint)::integer end)) at time zone 'Africa/Lagos')::date=daily
        then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when deliveries_today=0 then c.second_delay_minutes
          else c.followup_min_minutes+mod(abs(hashtext(r.user_id::text||':'||(sequence+1)::text)::bigint),
          (c.followup_max_minutes-c.followup_min_minutes+1)::bigint)::integer end)) else null end end,
      schedule_day=daily,updated_at=now() where user_id=r.user_id;
    made:=made+1;
  end loop;
  return made;
end; $$;
revoke all on function public.good_vibes_schedule_due(integer) from public,anon,authenticated;
grant execute on function public.good_vibes_schedule_due(integer) to service_role;

create function public.good_vibes_claim_push(batch_size integer default 50)
returns table(outbox_id bigint,claim_token uuid,attempts integer,endpoint text,p256dh text,auth_key text,body text)
language plpgsql security definer set search_path=''
as $$ begin
  if auth.role()<>'service_role' or batch_size<1 or batch_size>200 then raise insufficient_privilege; end if;
  update public.good_vibes_push_outbox q set status='skipped',locked_until=null,claim_token=null
    where q.status in('pending','leased') and (not eba_private.connect_is_active(q.recipient_id)
      or q.scheduled_day<>(now() at time zone 'Africa/Lagos')::date
      or exists(select 1 from public.good_vibes_preferences p where p.user_id=q.recipient_id and p.muted)
      or not exists(select 1 from public.web_push_subscriptions s where s.id=q.subscription_id and s.user_id=q.recipient_id));
  return query with picked as (
    select q.id from public.good_vibes_push_outbox q where ((q.status='pending' and q.available_at<=now()) or (q.status='leased' and q.locked_until<now()))
      and q.scheduled_day=(now() at time zone 'Africa/Lagos')::date
      and (now() at time zone 'Africa/Lagos')::time >= (select work_start from public.good_vibes_settings where singleton)
      and (now() at time zone 'Africa/Lagos')::time < (select work_end from public.good_vibes_settings where singleton)
       and extract(isodow from (now() at time zone 'Africa/Lagos')::date)<6
      order by q.id for update skip locked limit batch_size
  ), claimed as (
    update public.good_vibes_push_outbox q set status='leased',attempts=q.attempts+1,locked_until=now()+interval '2 minutes',claim_token=gen_random_uuid()
      from picked where q.id=picked.id returning q.*
  ) select q.id,q.claim_token,q.attempts,s.endpoint,s.p256dh,s.auth_key,q.body from claimed q
    join public.web_push_subscriptions s on s.id=q.subscription_id and s.user_id=q.recipient_id
    where eba_private.connect_is_active(q.recipient_id)
      and not exists(select 1 from public.good_vibes_preferences p where p.user_id=q.recipient_id and p.muted);
end; $$;
revoke all on function public.good_vibes_claim_push(integer) from public,anon,authenticated;
grant execute on function public.good_vibes_claim_push(integer) to service_role;

create function public.good_vibes_finish_push(p_outbox_id bigint,p_claim_token uuid,p_result text,p_error_code text default null)
returns boolean language plpgsql security definer set search_path=''
as $$ declare v boolean; u uuid;
begin
  if auth.role()<>'service_role' or p_claim_token is null or p_result not in('sent','retry','dead','skipped') then raise insufficient_privilege; end if;
  select recipient_id into u from public.good_vibes_push_outbox where id=p_outbox_id;
  if u is null then return false; end if;
  perform 1 from public.good_vibes_state where user_id=u for update;
  update public.good_vibes_push_outbox q set status=case p_result when 'retry' then 'pending' else p_result end,
    available_at=case when p_result='retry' then eba_private.good_vibes_next_work_time(now()+least(interval '1 hour',interval '5 seconds'*power(2,least(q.attempts,9)))) else q.available_at end,
    locked_until=null,claim_token=null,sent_at=case when p_result='sent' then now() else q.sent_at end,last_error_code=left(p_error_code,64)
    where q.id=p_outbox_id and q.status='leased' and q.claim_token=p_claim_token
      and eba_private.connect_is_active(q.recipient_id)
      and not exists(select 1 from public.good_vibes_preferences p where p.user_id=q.recipient_id and p.muted)
      and exists(select 1 from public.web_push_subscriptions s where s.id=q.subscription_id and s.user_id=q.recipient_id)
      and q.scheduled_day=(now() at time zone 'Africa/Lagos')::date
      and (now() at time zone 'Africa/Lagos')::time >= (select work_start from public.good_vibes_settings where singleton)
      and (now() at time zone 'Africa/Lagos')::time < (select work_end from public.good_vibes_settings where singleton)
      and extract(isodow from (now() at time zone 'Africa/Lagos')::date)<6
    returning true,q.recipient_id into v,u;
  return coalesce(v,false);
end; $$;
revoke all on function public.good_vibes_finish_push(bigint,uuid,text,text) from public,anon,authenticated;
grant execute on function public.good_vibes_finish_push(bigint,uuid,text,text) to service_role;

commit;
