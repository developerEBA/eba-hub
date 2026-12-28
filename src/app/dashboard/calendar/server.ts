import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createStaffClient, getEmployeeCalendarAccess, getHodDashboardAccess, getStaffRole } from "../../../lib/staff-auth";
import { departmentLabels, viewRange, type CalendarView, type Directory, type Meeting, type MeetingPerson, type Person } from "./model";

const legacyMeetingColumns = "id,series_id,organizer_id,ordinal,original_starts_at,title,agenda,starts_at,ends_at,timezone,frequency,recurrence_until,attendee_ids,department_targets,status,version,join_url,sync_status,recording_status,link_error_code";
const sourceMeetingColumns=legacyMeetingColumns+",source";
const audienceMeetingColumns=sourceMeetingColumns+",audience,audience_version";
export const meetingColumns = audienceMeetingColumns+",joining_closed_at,call_end_status";
const missingSource = (error: {code:string;message:string}|null) => !!error && ["42703","PGRST204"].includes(error.code) && /source|audience|joining_closed_at|call_end_status/.test(error.message);
export const calendarHeaders = { "Cache-Control": "private, no-store" };
export const setupMessage = "Calendar is temporarily unavailable. Try again later.";
export function calendarAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
export async function calendarAuth() {
  const client = await createStaffClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data.user || !data.user.email_confirmed_at || !data.user.email || !/^[^@]+@enibrand\.com$/i.test(data.user.email)) return null;
  const role = await getStaffRole(client, data.user);
  if (role) return { client, user: data.user, role, departments: [] as string[] };
  const hod = await getHodDashboardAccess(client, data.user);
  if (hod) return { client, user: data.user, role: hod.role, departments: hod.departments };
  const employee = await getEmployeeCalendarAccess(client, data.user);
  return employee ? { client, user: data.user, role: employee, departments: [] as string[] } : null;
}
type StaffClient = NonNullable<Awaited<ReturnType<typeof createStaffClient>>>;
export type CalendarRole = "CEO" | "Admin" | "HOD" | "Employee";
export async function loadMeetings(client: StaffClient, userId: string, view: CalendarView = "week", limit = 200,role?:CalendarRole,weekStart?:string) {
  const range = viewRange(view,new Date(),weekStart);


  const queryFor = (columns:string) => {
  let query = client.from("calendar_occurrences").select(columns);
  if(role==="Employee")query=query.contains("attendee_ids",[userId]);


  query=query.eq("status", "scheduled").gt("ends_at", range.from);
  if (view !== "upcoming") query = query.lt("starts_at", range.to);
  return query.order("starts_at").order("id").limit(limit + 1).overrideTypes<Meeting[],{merge:false}>();
  };
  let result = await queryFor(meetingColumns);
  if (missingSource(result.error)) result = await queryFor(audienceMeetingColumns);
  if (missingSource(result.error)) result = await queryFor(sourceMeetingColumns);
  if (missingSource(result.error)) result = await queryFor(legacyMeetingColumns);
  return { meetings: (result.data ?? []).slice(0, limit) as Meeting[], truncated: (result.data?.length ?? 0) > limit, ready: !result.error, error: result.error ? setupMessage : null };
}
export async function loadTodayFocusMeetings(client: StaffClient,userId:string,_role:CalendarRole,limit=200) {
  const now=new Date();
  const range=viewRange("today",now);
  const pageFor=(columns:string,from:number,kind:"organizer"|"attendee")=>{
    let query=client.from("calendar_occurrences").select(columns)
      .eq("status","scheduled").gt("ends_at",now.toISOString()).lt("starts_at",range.to);
    // Calendar visibility is not evidence that the signed-in person is
    // attending. Today’s Focus is limited to their own hosted/invited meetings.
    query=kind==="organizer"?query.eq("organizer_id",userId):query.contains("attendee_ids",[userId]);
    return query.order("starts_at").order("id").range(from,from+limit-1).overrideTypes<Meeting[],{merge:false}>();
  };
  const allPages=async(columns:string)=>{
    const meetings=new Map<string,Meeting>();
    for(let from=0;;from+=limit){
      const [organized,invited]=await Promise.all([pageFor(columns,from,"organizer"),pageFor(columns,from,"attendee")]);
      if(organized.error)return {meetings:[] as Meeting[],error:organized.error};
      if(invited.error)return {meetings:[] as Meeting[],error:invited.error};
      const organizedPage=(organized.data??[]) as Meeting[];
      const invitedPage=(invited.data??[]) as Meeting[];
      for(const meeting of [...organizedPage,...invitedPage])if(meeting.source!=="google")meetings.set(meeting.id,meeting);
      if(organizedPage.length<limit&&invitedPage.length<limit)break;
    }
    return {meetings:[...meetings.values()].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id)),error:null};
  };
  let result=await allPages(meetingColumns);
  if(missingSource(result.error))result=await allPages(audienceMeetingColumns);
  if(missingSource(result.error))result=await allPages(sourceMeetingColumns);
  if(missingSource(result.error))result=await allPages(legacyMeetingColumns);
  return {meetings:result.meetings,ready:!result.error,error:result.error?setupMessage:null};
}
export async function countMeetingsToday(client: StaffClient,userId: string,role: CalendarRole,now=new Date()) {
  const range=viewRange("today",now);
  try {
    let query=client.from("calendar_occurrences").select("id",{count:"exact",head:true})
      .eq("status","scheduled").gt("ends_at",now.toISOString()).gt("ends_at",range.from).lt("starts_at",range.to);
    if(role==="Employee")query=query.contains("attendee_ids",[userId]);
    const result=await query;
    return {count:result.count??null,error:result.error};
  } catch(error) {
    return {count:null,error};
  }
}
export async function loadOverviewMeetings(client:StaffClient,userId:string,role:CalendarRole,sharedFocus?:ReturnType<typeof loadTodayFocusMeetings>) {
  if (role === "HOD") {
    const [result, today, departmentResult] = await Promise.all([
      loadMeetings(client,userId,"upcoming",200,role),
      sharedFocus ?? loadTodayFocusMeetings(client,userId,role),
      client.from("staff_department_assignments").select("department").eq("user_id",userId),
    ]);
    const departments = new Set((departmentResult.data ?? []).map((row) => row.department));
    // The server query is RLS-scoped; this guard additionally limits results to
    // company-visible, explicitly invited/organized, or assigned-department events.
    const eligible = result.meetings.filter(meeting => meeting.source !== "google"
      && meeting.audience !== "private"
      && (meeting.audience === "company" || meeting.audience === "general"
        || meeting.organizer_id === userId || meeting.attendee_ids.includes(userId)
        || meeting.department_targets.some((department) => departments.has(department))));
    return { ...result, meetings: eligible, todayCount: today.ready ? today.meetings.length : null, todayCountError: !today.ready };
  }
  const [result,today]=await Promise.all([
    loadMeetings(client,userId,"upcoming",200,role),
    countMeetingsToday(client,userId,role),
  ]);
  return {...result,meetings:result.meetings.filter(meeting=>meeting.source!=="google"),todayCount:result.ready?today.count:null,todayCountError:result.ready&&Boolean(today.error)};
}
export async function findMeeting(client: StaffClient, userId: string, id: string,role?:CalendarRole) {
  const queryFor = (columns:string) => {
    let query=client.from("calendar_occurrences").select(columns).eq("id",id);
    if(role==="Employee")query=query.contains("attendee_ids",[userId]);
    return query.maybeSingle().overrideTypes<Meeting|null,{merge:false}>();
  };
  let result = await queryFor(meetingColumns);
  if(missingSource(result.error))result=await queryFor(audienceMeetingColumns);
  if(missingSource(result.error))result=await queryFor(sourceMeetingColumns);
  return missingSource(result.error) ? await queryFor(legacyMeetingColumns) : result;
}


export async function loadMeetingPeople(client:StaffClient,meetings:Meeting[]):Promise<MeetingPerson[]> {
  const ids=[...new Set(meetings.flatMap(m=>[m.organizer_id,...m.attendee_ids]))].slice(0,100);
  if(!ids.length)return [];
  try{
    const result=await client.from("connect_profiles").select("user_id,display_name,avatar_url").in("user_id",ids)
      .limit(100).abortSignal(AbortSignal.timeout(2000)).overrideTypes<MeetingPerson[],{merge:false}>();
    return result.error?[]:result.data??[];
  }catch{return []}
}
export async function loadDirectory(role?: CalendarRole): Promise<Directory> {
  const admin = calendarAdmin();
  if (!admin) return { people: [], requiredParticipants: [], departments: [], ready: false };
  const roles = ["ceo","admin","hod","staff"];
  const memberships = await admin.from("staff_memberships").select("user_id,role").eq("status", "active").in("role", roles).order("user_id").limit(500);
  if (memberships.error) return { people: [], requiredParticipants: [], departments: [], ready: false };
  const ids = (memberships.data ?? []).map((person) => person.user_id);
  const batches = [];
  for (let offset=0; offset<ids.length; offset+=100) batches.push(ids.slice(offset,offset+100));
  const lookups = await Promise.all(batches.map((batch) => Promise.all([
    admin.from("connect_profiles").select("user_id,display_name").in("user_id", batch),
    admin.from("staff_department_assignments").select("user_id,department").in("user_id", batch),
  ])));
  if (lookups.some(([profiles,assignments]) => profiles.error || assignments.error)) return { people: [], requiredParticipants: [], departments: [], ready: false };
  const names = new Map(lookups.flatMap(([profiles]) => profiles.data ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const assignments = lookups.flatMap(([,response]) => response.data ?? []);
  const users = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (users.error) return { people: [], requiredParticipants: [], departments: [], ready: false };
  const directoryUsers = users.data.users as unknown as {
    id: string;
    email?: string;
    email_confirmed_at?: string | null;
    deleted_at?: string | null;
    banned_until?: string | null;
  }[];
  const verified = new Set(directoryUsers.filter((user) => user.email && /^[^@]+@enibrand\.com$/i.test(user.email)
    && user.email_confirmed_at && !user.deleted_at && (!user.banned_until || new Date(user.banned_until) <= new Date())).map((user) => user.id));
  const eligibleAssignments = assignments.filter((row) => verified.has(row.user_id));
  const people = (memberships.data ?? []).map((person) => ({ user_id: person.user_id, role: person.role,
    display_name: names.get(person.user_id) ?? `${person.role.toUpperCase()} · ${person.user_id.slice(0,6)}`,
    departments: eligibleAssignments.filter((row) => row.user_id === person.user_id).map((row) => row.department),
  })).filter((person) => verified.has(person.user_id) && (person.role === "ceo" || person.role === "admin"
    || (role === "HOD" && ["hod","staff"].includes(person.role) && (person.role !== "hod" || eligibleAssignments.some((row) => row.user_id === person.user_id)))
    || ((role === "CEO" || role === "Admin") && person.role === "staff"))) as Person[];
  const requiredParticipants = (memberships.data ?? []).map((person) => ({ user_id: person.user_id, role: person.role,
    display_name: names.get(person.user_id) ?? `${person.role.toUpperCase()} · ${person.user_id.slice(0,6)}`,
    departments: assignments.filter((row) => row.user_id === person.user_id).map((row) => row.department),
  })).filter((person) => role !== "HOD" && verified.has(person.user_id) && (person.role === "ceo" || person.role === "admin"
    || (person.role === "hod" && assignments.some((row) => row.user_id === person.user_id && row.department === "communications")))) as Person[];
  const eligibleDepartmentPeople = (memberships.data ?? []).filter((member) => verified.has(member.user_id)
    && ["ceo","admin","hod","staff"].includes(member.role)
    && (member.role !== "hod" || eligibleAssignments.some((row) => row.user_id === member.user_id)));
  const departments = Object.entries(departmentLabels).map(([id,label]) => ({ id, label, count: eligibleDepartmentPeople.filter((person) =>
    eligibleAssignments.some((row) => row.user_id === person.user_id && row.department === id)).length })).filter((department) => department.count > 0);
  return { people, requiredParticipants, departments, ready: true };
}
