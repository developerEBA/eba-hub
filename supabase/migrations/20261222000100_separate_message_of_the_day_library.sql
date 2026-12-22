begin;

create table public.message_of_the_day_messages (
  id smallint primary key check (id between 1 and 365),
  message text not null unique check (length(btrim(message)) between 1 and 400),
  enabled boolean not null default true
);
alter table public.message_of_the_day_messages enable row level security;
revoke all on public.message_of_the_day_messages from public,anon,authenticated;
grant select,insert,update,delete on public.message_of_the_day_messages to service_role;

insert into public.message_of_the_day_messages(id,message) values
(1,'Choose the work that matters, then give it your full attention.'),
(2,'A clear decision can turn a crowded day into a useful one.'),
(3,'Make room for the question that moves this work forward.'),
(4,'One thoughtful improvement can change how a whole process feels.'),
(5,'Give your best idea a chance to become a practical next step.'),
(6,'The first draft is a doorway; walk through it and keep shaping.'),
(7,'Quiet concentration often produces the loudest results.'),
(8,'Let today’s priorities guide your effort, not every interruption.'),
(9,'A well-chosen next move is more powerful than a perfect plan.'),
(10,'Treat the difficult part as the place where your craft grows.'),
(11,'A useful question can save hours of confident guessing.'),
(12,'Your attention is valuable; spend it where it can make a difference.'),
(13,'Start with what you know, then investigate what you do not.'),
(14,'Progress gets easier to see when you name the next action.'),
(15,'The details you notice today can prevent tomorrow’s rework.'),
(16,'Bring patience to the problem and urgency to the learning.'),
(17,'An honest estimate helps good work arrive at the right time.'),
(18,'Make the complicated clear enough for someone else to use.'),
(19,'A strong finish begins with a sensible first commitment.'),
(20,'Let evidence refine your opinion without shrinking your curiosity.'),
(21,'Use the tools you have while building the skills you need.'),
(22,'Today’s small decision may become someone else’s dependable system.'),
(23,'Protect a little space for thinking before the day fills up.'),
(24,'Choose clarity over cleverness when people need to act.'),
(25,'A steady hand can bring order to a surprisingly tangled task.'),
(26,'Give important work a beginning, a boundary, and a finish.'),
(27,'Good judgment includes knowing which detail can wait.'),
(28,'Make the next step visible, and the path becomes less daunting.'),
(29,'A useful result beats an impressive explanation without a result.'),
(30,'Notice what is working before you decide what to change.'),
(31,'You can make a meaningful contribution without doing everything.'),
(32,'Today is a good place to turn intention into a first attempt.'),
(33,'A little structure gives ambitious ideas somewhere to land.'),
(34,'Ask what success looks like before measuring how far you are.'),
(35,'Leave the work clearer than you found it.'),
(36,'Focus is the art of returning to what matters.'),
(37,'Make a decision that your future self can understand.'),
(38,'Strong work grows from attention paid to ordinary moments.'),
(39,'A promising direction is worth testing with a small experiment.'),
(40,'Your best pace is the one that lets quality keep up.'),
(41,'Some problems become smaller when you describe them precisely.'),
(42,'Begin with the outcome people need, then design backward.'),
(43,'The next useful answer may start with a better question.'),
(44,'Aim for work that is both thoughtful and easy to maintain.'),
(45,'A clear handoff is part of completing the task.'),
(46,'Make time for the work that will matter next week.'),
(47,'Good plans leave room for what reality teaches.'),
(48,'A careful review is a gift to everyone who comes after.'),
(49,'Bring your whole mind to one thing before dividing it.'),
(50,'A small improvement repeated well becomes a lasting advantage.'),
(51,'Learning starts when certainty makes room for another possibility.'),
(52,'Every unfamiliar task is a chance to widen your range.'),
(53,'You do not need mastery to make a worthwhile beginning.'),
(54,'Let useful feedback sharpen the work, not define your worth.'),
(55,'A mistake examined kindly can become excellent instruction.'),
(56,'Curiosity keeps experience from becoming routine.'),
(57,'The skill you practice today will serve a future challenge.'),
(58,'Ask for the explanation that helps you learn the principle.'),
(59,'Improvement often arrives disguised as a second attempt.'),
(60,'Stay teachable, especially when the familiar answer feels easy.'),
(61,'A new perspective can reveal an option you could not see alone.'),
(62,'Give yourself permission to be a beginner at something useful.'),
(63,'The lesson is more valuable when you carry it into the next choice.'),
(64,'Progress can be quiet while your understanding becomes stronger.'),
(65,'Try the method, observe the result, and adjust with care.'),
(66,'A thoughtful review turns experience into knowledge.'),
(67,'There is room to improve without dismissing what you already do well.'),
(68,'Let the challenge teach you how to prepare for the next one.'),
(69,'Keep a record of what you learn; memory is an unreliable notebook.'),
(70,'You can revise your approach without abandoning your goal.'),
(71,'A good mentor helps you see your own next step.'),
(72,'Share what you have learned while the lesson is still fresh.'),
(73,'Practice makes good judgment easier to reach under pressure.'),
(74,'The honest admission “I don’t know yet” opens a useful door.'),
(75,'Make today’s discovery available to the person who needs it.'),
(76,'Growth is built from choices that stretch you at a humane pace.'),
(77,'A challenging question is an invitation to expand your thinking.'),
(78,'Experience becomes expertise when reflection joins repetition.'),
(79,'Choose the feedback that helps you serve the work better.'),
(80,'You can be proud of progress and still remain open to change.'),
(81,'A new tool matters most when it solves a real human problem.'),
(82,'Explore the edge of your knowledge with humility and purpose.'),
(83,'Today’s practice is preparation for tomorrow’s opportunity.'),
(84,'Treat a setback as information before treating it as a verdict.'),
(85,'The willingness to learn keeps good work from becoming stale.'),
(86,'You are allowed to change your mind when better evidence appears.'),
(87,'A careful question can reveal the assumption worth testing.'),
(88,'Let small experiments answer questions that debate cannot settle.'),
(89,'Each useful correction brings the result closer to its purpose.'),
(90,'Learn the reason behind the process, not only the steps.'),
(91,'Your craft improves whenever you notice and adjust.'),
(92,'Read widely enough to borrow ideas from unexpected places.'),
(93,'A different route can lead to the same worthy destination.'),
(94,'Be patient with the learning curve; it is part of the work.'),
(95,'Ask someone to show you what experience has taught them.'),
(96,'The capacity to adapt is a skill you can practice.'),
(97,'Understanding grows when you explain an idea in plain language.'),
(98,'Let a hard lesson make your future work more considered.'),
(99,'A fresh approach begins with noticing the old one clearly.'),
(100,'There is strength in being both experienced and still curious.'),
(101,'The best teams make it safe to ask for clarity.'),
(102,'Give credit where the effort began and where it grew.'),
(103,'Trust is built through promises kept in ordinary moments.'),
(104,'A generous handoff can make another person’s work possible.'),
(105,'Collaboration turns separate strengths into shared momentum.'),
(106,'Listen for the need beneath the words, then respond to both.'),
(107,'Make space for the quieter insight in the room.'),
(108,'Respectful disagreement can protect the quality of a decision.'),
(109,'A clear update saves your colleagues from avoidable uncertainty.'),
(110,'The team gets stronger when knowledge does not stay locked away.'),
(111,'Offer help in a way that leaves the other person in control.'),
(112,'A thoughtful thank-you tells someone their effort was seen.'),
(113,'Make the shared goal bigger than the need to be right.'),
(114,'Good teamwork includes asking before assuming.'),
(115,'A little context can make a request easier to answer well.'),
(116,'People do their best work when expectations are clear and fair.'),
(117,'Treat another person’s time as carefully as your own.'),
(118,'A reliable teammate brings truth early, not just good news.'),
(119,'Make the next person’s contribution easier to add.'),
(120,'Different strengths can create a result none could reach alone.'),
(121,'A kind correction can protect both the relationship and the result.'),
(122,'Invite perspectives before the decision becomes difficult to change.'),
(123,'Shared understanding is progress, even before the task is done.'),
(124,'Be precise about the problem and generous about the person.'),
(125,'A team learns faster when it can discuss misses without blame.'),
(126,'Offer a useful detail that helps someone move forward.'),
(127,'Good partners make room for questions before the deadline.'),
(128,'The quality of a conversation can improve the quality of the work.'),
(129,'Make your contribution easy to find, understand, and build upon.'),
(130,'Notice when someone has made the difficult part look simple.'),
(131,'A fair process gives every capable voice a chance to matter.'),
(132,'Strong relationships are maintained before they are urgently needed.'),
(133,'Clarify ownership so good intentions turn into completed work.'),
(134,'Share a lesson that saves another person from the same obstacle.'),
(135,'A considerate reply can keep a busy day from becoming a harder one.'),
(136,'Make room for a colleague’s context before judging their choice.'),
(137,'Reliable teamwork is built by being present when you said you would.'),
(138,'Take shared responsibility for the outcome, not just your piece.'),
(139,'Ask what support would help instead of deciding what is needed.'),
(140,'The best collaboration gives people both direction and room to think.'),
(141,'A respectful boundary can make cooperation last longer.'),
(142,'When people feel heard, difficult work becomes more workable.'),
(143,'Celebrate a team result by remembering the individual efforts inside it.'),
(144,'A clear agenda gives thoughtful people more room to contribute.'),
(145,'Make the promise small enough to keep and meaningful enough to matter.'),
(146,'Distribute the knowledge as carefully as you distribute the work.'),
(147,'Good partnerships make candour feel useful rather than threatening.'),
(148,'Ask one more question before a misunderstanding becomes a pattern.'),
(149,'Shared success is made from many contributions made with care.'),
(150,'You can be direct and considerate in the same sentence.'),
(151,'Resilience is choosing a useful next move after the unexpected.'),
(152,'A difficult morning does not get to write the whole day.'),
(153,'You can meet a demanding season one considered decision at a time.'),
(154,'When the plan changes, your purpose can still guide you.'),
(155,'A pause can help you return to the problem with better judgment.'),
(156,'You have handled uncertainty before; use what that taught you.'),
(157,'Strength can look like asking for support at the right moment.'),
(158,'A setback changes the route, not necessarily the destination.'),
(159,'Keep the lesson; release the story that you cannot improve.'),
(160,'Restoring your perspective is part of solving the problem.'),
(161,'Take the next step that is possible, not the entire staircase.'),
(162,'Hard work deserves a pace you can sustain.'),
(163,'A challenge can test your method without measuring your potential.'),
(164,'You can recover momentum by making one honest commitment.'),
(165,'The road back to confidence begins with evidence of effort.'),
(166,'When progress feels hidden, look for what you now understand.'),
(167,'You are not behind simply because your route looks different.'),
(168,'Composure gives your best thinking a chance to return.'),
(169,'A change of plan is not a failure of character.'),
(170,'Let persistence mean returning wisely, not refusing to adjust.'),
(171,'The weight of a problem can lessen when it is shared clearly.'),
(172,'Your response to a rough result can shape the next one.'),
(173,'Every complicated chapter can still contain a worthwhile next page.'),
(174,'Keep your standards high and your self-talk fair.'),
(175,'Progress may be slower than expected and still be real.'),
(176,'You can begin again without pretending the earlier effort was wasted.'),
(177,'A calm review can turn disappointment into a better plan.'),
(178,'There is courage in continuing with a changed strategy.'),
(179,'Be patient with the part of the process you cannot rush.'),
(180,'The next attempt benefits from everything the last one revealed.'),
(181,'Your capacity is not cancelled by one difficult outcome.'),
(182,'Make room for recovery so your effort can remain generous.'),
(183,'A steady return to purpose can outlast a burst of pressure.'),
(184,'It is possible to acknowledge the strain and still find a way.'),
(185,'Difficult work can reveal strengths you had not needed before.'),
(186,'You can ask for a reset before frustration chooses your response.'),
(187,'A tough moment is temporary; the skill you build can stay.'),
(188,'Choose a response that leaves you able to respect yourself later.'),
(189,'The effort you make to regroup is part of your progress.'),
(190,'Let hope be practical: name the action that could help.'),
(191,'You need not solve every part to improve one part.'),
(192,'Uncertainty is easier to carry when the next step is concrete.'),
(193,'Give yourself the time to make a thoughtful recovery.'),
(194,'A new attempt is stronger when it includes a new insight.'),
(195,'Even a narrow path can lead somewhere worthwhile.'),
(196,'Keep going in a way that leaves space for your wellbeing.'),
(197,'The ability to adapt is evidence of strength, not compromise.'),
(198,'A delay can be frustrating without being the end of progress.'),
(199,'When the work is heavy, let perspective share the load.'),
(200,'Your next chapter can use what this one has taught you.'),
(201,'Creativity often begins by noticing what everyone has overlooked.'),
(202,'Give the unusual idea enough room to explain itself.'),
(203,'A fresh solution may come from combining familiar things differently.'),
(204,'Make a quick sketch of the idea before judging its shape.'),
(205,'The useful question is sometimes “what else could this be?”'),
(206,'Imagination becomes practical when it meets a real need.'),
(207,'Try a smaller version of the bold idea and learn from it.'),
(208,'A constraint can help you discover a more elegant answer.'),
(209,'Look beyond the obvious example for a more fitting inspiration.'),
(210,'Curiosity can turn an ordinary process into a design opportunity.'),
(211,'Good ideas improve when they are invited into honest conversation.'),
(212,'The first workable solution may be a bridge to a better one.'),
(213,'A new combination can make old resources newly valuable.'),
(214,'Explore the edge case; it may show you the central need.'),
(215,'Creative thinking is useful wherever a better way is possible.'),
(216,'Let the user’s experience guide the elegance of the solution.'),
(217,'A different question can unlock a different set of answers.'),
(218,'The best innovation may remove a step instead of adding a feature.'),
(219,'Build something small enough to test and meaningful enough to teach.'),
(220,'Borrow a perspective from a field you do not usually consult.'),
(221,'A rough model can make an abstract idea easier to improve.'),
(222,'Wonder is a practical tool when you are willing to investigate.'),
(223,'Design for the moment when the plan meets a real person.'),
(224,'Notice friction; it often points toward an opportunity.'),
(225,'An unexpected connection can be the beginning of better work.'),
(226,'Make the familiar useful in a way people have not experienced yet.'),
(227,'Original thinking grows when you give it patient attention.'),
(228,'Ask how the solution could become simpler without becoming weaker.'),
(229,'A prototype can answer what another meeting cannot.'),
(230,'Keep an open lane for ideas that arrive outside the agenda.'),
(231,'Creativity and discipline can make excellent partners.'),
(232,'A compelling idea deserves a test against everyday reality.'),
(233,'Rearrange the pieces before assuming the picture is fixed.'),
(234,'A thoughtful experiment can make room for a surprising result.'),
(235,'Find the human need hiding inside the technical request.'),
(236,'The better route may be shorter because someone asked why.'),
(237,'Give an unfinished thought a chance to become clearer.'),
(238,'Observe the workaround; it may reveal the product people actually need.'),
(239,'Use imagination to widen the options, then judgment to choose.'),
(240,'A small change in framing can make a large problem approachable.'),
(241,'Make the experience intuitive for someone who has never seen your notes.'),
(242,'Look for the simplest idea that still honours the complexity.'),
(243,'The next good idea may begin with a careful observation.'),
(244,'Creative confidence grows when ideas meet useful critique.'),
(245,'Try the path that teaches you the most, not only the fastest.'),
(246,'An elegant solution respects both the purpose and the people.'),
(247,'Think in possibilities before you settle on a single answer.'),
(248,'A well-placed question can redesign an entire conversation.'),
(249,'Make curiosity visible in the way you approach the task.'),
(250,'Fresh thinking can be grounded, generous, and ready to work.'),
(251,'Leadership begins by making the purpose understandable to others.'),
(252,'Use your influence to make good work easier to do.'),
(253,'A thoughtful decision considers who will live with its effects.'),
(254,'Set a direction clearly, then listen for what it needs.'),
(255,'The strongest authority makes room for honest information.'),
(256,'Lead with the standards you hope the team will trust.'),
(257,'A fair choice can take longer and still be the faster path.'),
(258,'Make the reason for the decision as clear as the decision.'),
(259,'Good leadership notices who has not yet been invited in.'),
(260,'Choose accountability that helps the work improve.'),
(261,'You can give direction without taking away someone’s judgment.'),
(262,'A leader’s calm can help others think through uncertainty.'),
(263,'Use your position to remove barriers, not to add distance.'),
(264,'The best decision may be the one people can carry forward together.'),
(265,'Fairness is a daily practice, especially when pressure rises.'),
(266,'Strong leadership includes changing course when the facts change.'),
(267,'Give people context, trust, and a clear measure of success.'),
(268,'The example you set becomes part of the team’s working culture.'),
(269,'Take responsibility for the outcome and share the credit for it.'),
(270,'A principled choice can be both kind and firm.'),
(271,'Protect time for the work only you can make possible.'),
(272,'A thoughtful leader develops more decision-makers, not more dependence.'),
(273,'Name the trade-off so people understand what the choice costs.'),
(274,'Your consistency can give a team confidence during change.'),
(275,'Invite challenge early enough for it to improve the outcome.'),
(276,'Good stewardship leaves resources stronger for the next person.'),
(277,'Make expectations visible so accountability can be fair.'),
(278,'The best authority is measured by the good it enables.'),
(279,'A difficult conversation can be an act of respect.'),
(280,'Think about the precedent your quick answer may create.'),
(281,'Use your voice to make room for a needed perspective.'),
(282,'Leadership is service expressed through decisions and follow-through.'),
(283,'Help the team see both the immediate task and the larger aim.'),
(284,'A leader who asks can learn what a leader who assumes misses.'),
(285,'Make the process worthy of the people expected to use it.'),
(286,'Responsible influence considers the unseen consequences too.'),
(287,'A clear boundary can protect the team’s ability to deliver.'),
(288,'Trust grows when people see how decisions are made.'),
(289,'Share the why, then let capable people shape the how.'),
(290,'Good oversight protects purpose while respecting expertise.'),
(291,'Act on what you learn, especially when it challenges your view.'),
(292,'A leader can be decisive without pretending to know everything.'),
(293,'Create conditions where people can do work they are proud of.'),
(294,'The strength of a team is visible in how it handles responsibility.'),
(295,'Choose transparency when it helps people make informed decisions.'),
(296,'Good governance makes the right action easier to choose.'),
(297,'Offer a clear standard and enough trust for people to meet it.'),
(298,'Leadership earns attention by honouring the attention of others.'),
(299,'Think beyond the announcement to the support that follows it.'),
(300,'Help someone else become confident in a responsibility you once held.'),
(301,'Purpose turns effort into something people can recognise and value.'),
(302,'The care you put into work can travel farther than you see.'),
(303,'Make usefulness your measure of a polished result.'),
(304,'A meaningful contribution does not need an audience to count.'),
(305,'Bring integrity to the details nobody is likely to inspect.'),
(306,'The reason behind your work can steady you through the difficult parts.'),
(307,'Make your standards visible in the choices you repeat.'),
(308,'A good outcome is stronger when the path to it is fair.'),
(309,'Your work matters most when it makes someone else’s day better.'),
(310,'Build for trust as carefully as you build for speed.'),
(311,'A useful legacy is made in the systems others can rely on.'),
(312,'Let your contribution reflect both competence and care.'),
(313,'The value of a task can live in who it helps.'),
(314,'Choose the honest shortcut: remove waste, never the essential safeguard.'),
(315,'A little foresight can spare many people a little frustration.'),
(316,'Make today’s work worthy of the trust placed in you.'),
(317,'The standard you keep becomes part of what others can expect.'),
(318,'A thoughtful finish gives the next beginning a stronger foundation.'),
(319,'Useful work can be ambitious without losing sight of people.'),
(320,'Make the result dependable enough to be shared with confidence.'),
(321,'Your contribution can matter even when it is one part of a larger whole.'),
(322,'Choose quality that survives handoff, change, and time.'),
(323,'Let responsibility make your work more intentional.'),
(324,'The best proof of a process is how well it serves people.'),
(325,'Treat every commitment as a chance to build credibility.'),
(326,'Meaningful work asks for both skill and a sense of consequence.'),
(327,'Make a choice that aligns your actions with your values.'),
(328,'A reliable result is a quiet form of respect.'),
(329,'Leave a useful trail so the next person can continue wisely.'),
(330,'The purpose of progress is a better experience for someone.'),
(331,'You can make excellence feel human.'),
(332,'A good decision today can reduce friction for many tomorrows.'),
(333,'Practice the kind of care you want built into the culture.'),
(334,'Give your work a reason that is larger than finishing it.'),
(335,'A fair result is part of a successful result.'),
(336,'Build confidence by making your promises match your actions.'),
(337,'Your choices can make a workplace more thoughtful.'),
(338,'Do the necessary work in a way you can stand behind.'),
(339,'Let your effort create value that is clear to its recipient.'),
(340,'Strong foundations make future ambition safer to pursue.'),
(341,'Make a little progress today that your team can build on tomorrow.'),
(342,'Keep the human purpose in view when the process gets technical.'),
(343,'An ethical choice is an investment in durable trust.'),
(344,'Let your work show care for those who depend on it.'),
(345,'The best result balances what is possible with what is right.'),
(346,'A well-kept promise can strengthen an entire working relationship.'),
(347,'Small acts of ownership can make shared goals dependable.'),
(348,'Build something that remains useful after the applause fades.'),
(349,'Bring intention to the work and respect to the people around it.'),
(350,'A thoughtful contribution can improve a system beyond your own desk.'),
(351,'Let what matters guide what gets your time.'),
(352,'Good work leaves fewer questions and more possibility.'),
(353,'The way you do the task is part of what you deliver.'),
(354,'Make the outcome clear enough that its value can be recognised.'),
(355,'The trust you earn today can open a better conversation tomorrow.'),
(356,'A considerate process is a competitive strength.'),
(357,'Make quality visible through the care of your decisions.'),
(358,'Your work can be both efficient and deeply considered.'),
(359,'A purposeful day is built from choices that point in the same direction.'),
(360,'Leave one thing better understood than it was this morning.'),
(361,'The best kind of progress gives others room to progress too.'),
(362,'Create value that remains after the task leaves your hands.'),
(363,'Your integrity is part of the result, not a separate detail.'),
(364,'Finish with care; someone may depend on what you leave behind.'),
(365,'Make this day count in a way that still feels like you.');

create table public.message_of_the_day_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  message_day date,
  cycle integer not null default 0 check (cycle>=0),
  message_id smallint references public.message_of_the_day_messages(id),
  updated_at timestamptz not null default now()
);
alter table public.message_of_the_day_state enable row level security;
revoke all on public.message_of_the_day_state from public,anon,authenticated;
grant select,insert,update,delete on public.message_of_the_day_state to service_role;

create table public.message_of_the_day_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  cycle integer not null check (cycle>=0),
  message_id smallint not null references public.message_of_the_day_messages(id),
  shown_at timestamptz not null default now(),
  primary key(user_id,cycle,message_id)
);
alter table public.message_of_the_day_usage enable row level security;
revoke all on public.message_of_the_day_usage from public,anon,authenticated;
grant select,insert,update,delete on public.message_of_the_day_usage to service_role;

-- Preserve the initialization previously performed by the dashboard entry RPC.
create function eba_private.good_vibes_ensure_user_state(p_user uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare today date:=(now() at time zone 'Africa/Lagos')::date; c public.good_vibes_settings%rowtype; is_muted boolean;
begin
  if p_user is null or not eba_private.connect_is_active(p_user) then raise insufficient_privilege using message='Active Hub account required'; end if;
  select * into c from public.good_vibes_settings where singleton;
  insert into public.good_vibes_state(user_id,schedule_day,deliveries_today,next_delivery_at)
    values(p_user,today,0,eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes)))
    on conflict(user_id) do nothing;
  perform 1 from public.good_vibes_state where user_id=p_user for update;
  insert into public.good_vibes_preferences(user_id) values(p_user) on conflict(user_id) do nothing;
  select muted into is_muted from public.good_vibes_preferences where user_id=p_user;
  update public.good_vibes_state set
    schedule_day=today,
    deliveries_today=case when schedule_day is distinct from today then 0 else deliveries_today end,
    next_delivery_at=case when is_muted then null
      when schedule_day is distinct from today then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes))
      when next_delivery_at is null and deliveries_today<c.max_daily_notifications then
        eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when deliveries_today=0 then c.first_delay_minutes
          when deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end))
      else next_delivery_at end,
    updated_at=statement_timestamp()
  where user_id=p_user;
end $$;
revoke all on function eba_private.good_vibes_ensure_user_state(uuid) from public,anon,authenticated,service_role;

-- A legacy daily Good Vibes popup already shown today counts as today's
-- dashboard message, preventing a second popup during application rollout.
insert into public.message_of_the_day_state as current_state(user_id,message_day,cycle)
select user_id,(now() at time zone 'Africa/Lagos')::date,0
from public.good_vibes_state where message_day=(now() at time zone 'Africa/Lagos')::date
on conflict(user_id) do update set
  message_day=excluded.message_day,
  message_id=case when current_state.message_day is distinct from excluded.message_day then null else current_state.message_id end,
  updated_at=statement_timestamp();

create function public.message_of_the_day_entry()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); today date:=(now() at time zone 'Africa/Lagos')::date;
  s public.message_of_the_day_state%rowtype; selected public.message_of_the_day_messages%rowtype; next_cycle integer; first_entry boolean:=false;
begin
  if u is null or not eba_private.connect_is_active(u) then raise insufficient_privilege using message='Active Hub account required'; end if;
  perform eba_private.good_vibes_ensure_user_state(u);
  insert into public.message_of_the_day_state(user_id) values(u) on conflict(user_id) do nothing;
  select * into s from public.message_of_the_day_state where user_id=u for update;
  if s.message_day is distinct from today then
    next_cycle:=s.cycle;
    select * into selected from public.message_of_the_day_messages m
      where m.enabled and not exists(select 1 from public.message_of_the_day_usage h
        where h.user_id=u and h.cycle=next_cycle and h.message_id=m.id)
      order by md5(u::text||':'||next_cycle::text||':'||m.id::text),m.id limit 1;
    if selected.id is null then
      next_cycle:=next_cycle+1;
      select * into selected from public.message_of_the_day_messages m
        where m.enabled order by md5(u::text||':'||next_cycle::text||':'||m.id::text),m.id limit 1;
    end if;
    if selected.id is null then return jsonb_build_object('message',null,'date',today,'show',false); end if;
    insert into public.message_of_the_day_usage(user_id,cycle,message_id) values(u,next_cycle,selected.id) on conflict do nothing;
    update public.message_of_the_day_state set message_day=today,cycle=next_cycle,message_id=selected.id,updated_at=statement_timestamp()
      where user_id=u returning * into s;
    first_entry:=true;
  else
    select * into selected from public.message_of_the_day_messages where id=s.message_id and enabled;
  end if;
  return jsonb_build_object('message',selected.message,'date',today,'show',first_entry);
end $$;
revoke all on function public.message_of_the_day_entry() from public,anon;
grant execute on function public.message_of_the_day_entry() to authenticated;

-- Carry forward every previously delivered Good Vibes message into the new
-- whole-library cycle so migration cannot cause an early repeat.
insert into public.good_vibes_message_usage(user_id,channel,period,cycle,message_id)
select distinct h.user_id,'push','any',coalesce(s.push_cycle,0),h.message_id
from public.good_vibes_message_usage h join public.good_vibes_state s on s.user_id=h.user_id
where h.channel='push'
on conflict do nothing;

-- Preserve the worker schedule while rotating through the whole Good Vibes
-- library once per user. Time-of-day matches are preferred; unused remaining
-- messages are used before the per-user cycle can repeat.
create or replace function public.good_vibes_schedule_due(batch_size integer default 100)
returns integer language plpgsql security definer set search_path=''
as $$
declare c public.good_vibes_settings%rowtype; r record; selected public.good_vibes_messages%rowtype;
  total integer; made integer:=0; now_lagos timestamp; daily date:=(now() at time zone 'Africa/Lagos')::date;
  period text; v_cycle integer;
begin
  if auth.role()<>'service_role' or batch_size<1 or batch_size>500 then raise insufficient_privilege; end if;
  select * into c from public.good_vibes_settings where singleton;
  now_lagos:=now() at time zone 'Africa/Lagos';
  -- Seed automatic Good Vibes state for active accounts, including people who
  -- have never opened Settings. State-first ordering matches the mute RPC.
  insert into public.good_vibes_state(user_id,schedule_day,deliveries_today,next_delivery_at)
  select m.user_id,daily,0,eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes))
  from public.staff_memberships m where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  insert into public.good_vibes_preferences(user_id)
  select m.user_id from public.staff_memberships m
  where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  -- Rollover always assigns the next configured work time. Repair same-day
  -- NULL deadlines left by the older dashboard entry or end-of-day handling.
  update public.good_vibes_state s set
    schedule_day=daily,
    deliveries_today=case when s.schedule_day is distinct from daily then 0 else s.deliveries_today end,
    next_delivery_at=case
      when p.muted then null
      when s.schedule_day is distinct from daily then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes))
      when s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications then
        eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when s.deliveries_today=0 then c.first_delay_minutes
          when s.deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end))
      else s.next_delivery_at end,
    updated_at=now()
  from public.good_vibes_preferences p
  where p.user_id=s.user_id and (s.schedule_day is distinct from daily
    or (not p.muted and s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications)
    or (p.muted and s.next_delivery_at is not null));
  -- A previous working day's notification can no longer be delivered. Retire
  -- it without changing its attempt count or sequence, and release any lease
  -- so it cannot block today's queue or be finalized by a stale worker.
  update public.good_vibes_push_outbox set status='skipped',locked_until=null,claim_token=null,
    last_error_code='workday_expired'
  where status in('pending','leased') and scheduled_day<daily;
  for r in select s.* from public.good_vibes_state s join public.good_vibes_preferences p on p.user_id=s.user_id and not p.muted
      where s.next_delivery_at<=now() and s.deliveries_today<c.max_daily_notifications and s.schedule_day=daily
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
    v_cycle:=r.push_cycle;
    select * into selected from public.good_vibes_messages m where enabled and time_of_day in ('any',period)
      and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=r.user_id and h.channel='push' and h.period='any' and h.cycle=v_cycle and h.message_id=m.id)
      order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    if selected.id is null then
      select * into selected from public.good_vibes_messages m where enabled
        and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=r.user_id and h.channel='push' and h.period='any' and h.cycle=v_cycle and h.message_id=m.id)
        order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    end if;
    if selected.id is null then
      v_cycle:=v_cycle+1;
      select * into selected from public.good_vibes_messages m where enabled and time_of_day in ('any',period)
        order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
      if selected.id is null then
        select * into selected from public.good_vibes_messages m where enabled order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
      end if;
    end if;
    insert into public.good_vibes_push_outbox(recipient_id,subscription_id,sequence,scheduled_day,message_id,body)
      select r.user_id,sub.id,r.sequence+1,daily,selected.id,selected.message from public.web_push_subscriptions sub
      where sub.user_id=r.user_id and eba_private.connect_is_active(r.user_id)
      order by sub.updated_at desc limit 1 on conflict(recipient_id,sequence) do nothing;
    if not found then continue; end if;
    insert into public.good_vibes_message_usage(user_id,channel,period,cycle,message_id)
      values(r.user_id,'push','any',v_cycle,selected.id) on conflict do nothing;
    update public.good_vibes_state set push_cursor=push_cursor+1,push_cycle=v_cycle,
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

-- Reconcile active accounts and roll the queue forward on every Cron tick,
-- including midnight/weekend ticks when no Vercel worker should be woken.
create or replace function eba_private.recover_good_vibes()
returns void language plpgsql security definer set search_path=''
as $$
declare v_now timestamptz:=clock_timestamp(); v_now_lagos timestamp:=clock_timestamp() at time zone 'Africa/Lagos';
  daily date; c public.good_vibes_settings%rowtype; v_wake boolean:=false;
begin
  if not exists(select 1 from eba_private.vercel_worker_wakeup_state s where s.worker_mode='good-vibes-only' and s.enabled) then return; end if;
  select * into c from public.good_vibes_settings where singleton;
  daily:=v_now_lagos::date;
  insert into public.good_vibes_state(user_id,schedule_day,deliveries_today,next_delivery_at)
  select m.user_id,daily,0,eba_private.good_vibes_next_work_time(v_now+make_interval(mins=>c.first_delay_minutes))
  from public.staff_memberships m where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  insert into public.good_vibes_preferences(user_id)
  select m.user_id from public.staff_memberships m
  where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  update public.good_vibes_state s set
    schedule_day=daily,
    deliveries_today=case when s.schedule_day is distinct from daily then 0 else s.deliveries_today end,
    next_delivery_at=case when p.muted then null
      when s.schedule_day is distinct from daily then eba_private.good_vibes_next_work_time(v_now+make_interval(mins=>c.first_delay_minutes))
      when s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications then
        eba_private.good_vibes_next_work_time(v_now+make_interval(mins=>case when s.deliveries_today=0 then c.first_delay_minutes
          when s.deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end))
      else s.next_delivery_at end,
    updated_at=v_now
  from public.good_vibes_preferences p
  where p.user_id=s.user_id and (s.schedule_day is distinct from daily
    or (not p.muted and s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications)
    or (p.muted and s.next_delivery_at is not null));
  -- Retire only prior-day work. Today's pending messages and retryable expired
  -- leases remain intact; the claim RPC still gates delivery by day and hours.
  update public.good_vibes_push_outbox set status='skipped',locked_until=null,claim_token=null,
    last_error_code='workday_expired'
  where status in('pending','leased') and scheduled_day<daily;
  if extract(isodow from v_now_lagos::date)>5 or v_now_lagos::time<c.work_start or v_now_lagos::time>=c.work_end then return; end if;
  if exists(select 1 from public.good_vibes_push_outbox q
      join public.web_push_subscriptions sub on sub.id=q.subscription_id and sub.user_id=q.recipient_id
      where q.status in ('pending','leased')
        and ((q.status='pending' and q.available_at<=v_now) or (q.status='leased' and q.locked_until<v_now))
        and q.scheduled_day=daily and eba_private.connect_is_active(q.recipient_id)
        and not exists(select 1 from public.good_vibes_preferences p where p.user_id=q.recipient_id and p.muted))
    or exists(select 1 from public.good_vibes_state s
      join public.good_vibes_preferences p on p.user_id=s.user_id and not p.muted
      where s.next_delivery_at<=v_now and s.schedule_day=daily and s.deliveries_today<c.max_daily_notifications
        and eba_private.connect_is_active(s.user_id)
        and exists(select 1 from public.web_push_subscriptions sub where sub.user_id=s.user_id)
        and not exists(select 1 from public.good_vibes_push_outbox q where q.recipient_id=s.user_id and q.status in ('pending','leased'))) then
    update eba_private.vercel_worker_wakeup_state s set last_requested_at=v_now
      where s.worker_mode='good-vibes-only' and (s.last_requested_at is null or s.last_requested_at<=v_now-interval '60 seconds')
      returning true into v_wake;
    if coalesce(v_wake,false) then perform eba_private.post_vercel_notification_worker('good-vibes-only'); end if;
  end if;
end $$;
revoke all on function eba_private.recover_good_vibes() from public,anon,authenticated,service_role;

-- Keep the old deployed dashboard RPC working until the new dashboard ships.
-- Both entry points mark the same Lagos day, so a mixed-version rollout cannot
-- show a legacy daily Good Vibes popup and a new Message of the Day popup twice.
create or replace function public.good_vibes_dashboard_entry()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); today date:=(now() at time zone 'Africa/Lagos')::date; s public.good_vibes_state%rowtype;
  selected public.good_vibes_messages%rowtype; total integer;
  first_entry boolean:=false; period text; v_period text; v_cycle integer; v_specific boolean;
begin
  if u is null or not eba_private.connect_is_active(u) then raise insufficient_privilege; end if;
  perform eba_private.good_vibes_ensure_user_state(u);
  insert into public.good_vibes_state(user_id) values(u) on conflict(user_id) do nothing;
  select * into s from public.good_vibes_state where user_id=u for update;
  insert into public.good_vibes_preferences(user_id) values(u) on conflict(user_id) do nothing;
  if exists(select 1 from public.message_of_the_day_state d where d.user_id=u and d.message_day=today) then
    select * into selected from public.good_vibes_messages where id=s.daily_message_id;
    return jsonb_build_object('message',selected.message,'category',selected.category,'date',today,'show',false);
  end if;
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
      daily_cycle=v_cycle,updated_at=now() where user_id=u returning * into s;
  end if;
  -- Also mark days whose legacy popup was selected before this function ran.
  -- Keeping this outside the selection branch covers mixed old/new app access.
  insert into public.message_of_the_day_state as current_state(user_id,message_day,cycle) values(u,today,0)
    on conflict(user_id) do update set
      message_day=excluded.message_day,
      message_id=case when current_state.message_day is distinct from excluded.message_day then null else current_state.message_id end,
      updated_at=statement_timestamp();
  select * into selected from public.good_vibes_messages where id=s.daily_message_id;
  return jsonb_build_object('message',selected.message,'category',selected.category,'date',today,'show',first_entry);
end $$;

notify pgrst,'reload schema';
commit;
