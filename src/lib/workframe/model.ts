export const roles = ["Employee", "HOD", "Admin", "CEO"] as const;
export type Role = typeof roles[number];
export type RequestStatus = "Pending" | "Approved" | "Changes requested" | "Declined";
export type RequestRecord = { id: string; title: string; department: string; category: string; from: Role; to: Role; status: RequestStatus; detail: string; feedback?: string };
export type Task = { id: string; title: string; owner: Role; project: string; done: boolean };
export type DemoMessage = { id: string; from: Role; room: "General" | "Development"; text: string };
export type Meeting = { id: string; title: string; date: string; time: string; organizer: Role; participants: Role[] };
export type Announcement = { id: string; title: string; body: string; from: Role; read: Role[] };
export type DemoState = { role: Role; approvals: RequestRecord[]; tasks: Task[]; messages: DemoMessage[]; meetings: Meeting[]; announcements: Announcement[] };
export const names: Record<Role, string> = { Employee: "Alex Morgan", HOD: "Jordan Lee", Admin: "Taylor Ellis", CEO: "Sam Rivera" };
export const departments = ["Graphics", "Development", "Communications", "Events", "Marketing", "Administration"] as const;
export const categories = { Graphics: ["Design approval","Logo approval","Flyer approval","Social media design approval","Printing approval"], Development:["Website approval","Website update approval","App approval","Software purchase approval","Website launch approval"], Communications:["Content approval","Caption approval","Announcement approval","Email approval","Press release approval"], Events:["Event approval","Event budget approval","Venue approval","Vendor approval","Event programme approval"], Marketing:["Campaign approval","Advertising approval","Marketing budget approval","Promotion approval","Partnership approval"], Administration:["Staff recruitment approval","Office purchase approval","Payment approval","Staff welfare approval","Office policy approval"] } as const;
export function recipients(role: Role): Role[] { return role === "Employee" ? ["HOD","Admin","CEO"] : role==="HOD" ? ["Admin","CEO"] : role==="Admin" ? ["CEO"] : []; }
export function seedDemo(now = new Date()): DemoState {
  const tomorrow = new Date(now); tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
  return { role:"Employee", approvals:[
    {id:"demo-a1", title:"Launch campaign homepage", department:"Development", category:"Website launch approval", from:"Employee",to:"HOD",status:"Pending",detail:"Review the updated landing page before launch."},
    {id:"demo-a2", title:"Design tool subscription", department:"Graphics",category:"Others",from:"HOD",to:"Admin",status:"Approved",detail:"Demo request for a design tool.",feedback:"Approved for the sample project."},
    {id:"demo-a3",title:"Quarterly planning budget",department:"Administration",category:"Payment approval",from:"Admin",to:"CEO",status:"Pending",detail:"Review the fictional team budget."}
  ], tasks:[
    {id:"demo-t1", title:"Review responsive homepage",owner:"Employee",project:"Website refresh",done:false},
    {id:"demo-t2", title:"Prepare QA checklist",owner:"Employee",project:"Website refresh",done:false},
    {id:"demo-t3", title:"Confirm project scope",owner:"HOD",project:"Website refresh",done:true},
    {id:"demo-t4", title:"Review resource requests",owner:"Admin",project:"Operations",done:false},
    {id:"demo-t5", title:"Review quarterly priorities",owner:"CEO",project:"Operations",done:false}
  ], messages:[
    {id:"demo-m1",from:"Admin",room:"General",text:"Welcome to the Workframe demo! All people and records here are fictional."},
    {id:"demo-m2",from:"HOD",room:"Development",text:"Please complete the homepage review before our next check-in."},
    {id:"demo-m3",from:"Employee",room:"Development",text:"I'm working on the responsive layout now."}
  ], meetings:[
    {id:"demo-c1",title:"Project check-in",date:tomorrow.toISOString().slice(0,10),time:"10:00",organizer:"HOD",participants:["Employee","HOD","Admin"]},
    {id:"demo-c2",title:"Leadership planning",date:tomorrow.toISOString().slice(0,10),time:"14:00",organizer:"CEO",participants:["CEO","Admin"]}
  ], announcements:[{id:"demo-n1",title:"Welcome to Workframe",body:"Explore your tasks, requests and messages, then switch roles to see the other side of a workflow.",from:"Admin",read:[]}] };
}
export function visibleApprovals(s:DemoState){return s.approvals.filter(a=>a.from===s.role||a.to===s.role);}
export function visibleTasks(s:DemoState){return s.tasks.filter(t=>t.owner===s.role||s.role==="Admin"||s.role==="CEO"||(s.role==="HOD"&&t.owner==="Employee"));}
export function visibleMeetings(s:DemoState){return s.meetings.filter(m=>m.participants.includes(s.role));}
export function roomsFor(role:Role):("General"|"Development")[]{return role==="Employee"||role==="HOD"?["General","Development"]:["General"];}
function safeText(value:unknown,max:number){if(typeof value!=="string"||value.trim().length===0||value.trim().length>max)throw Error("Enter a valid value.");return value.trim();}
function roleValue(value:unknown):Role {if(!roles.includes(value as Role))throw Error("Invalid role.");return value as Role;}
function full(array:unknown[]){if(array.length>=40)throw Error("This demo has reached its sample record limit. Start a new session.");}
export function updateDemo(previous:DemoState, action:unknown, id:string, now = new Date()):DemoState {
  if(!action||typeof action!=="object"||Array.isArray(action))throw Error("Invalid action.");
  const a=action as Record<string,unknown>; const s=structuredClone(previous); const role=s.role;
  switch(a.type){
    case "role": s.role=roleValue(a.role);break;
    case "reset": return seedDemo(now);
    case "request": {
      full(s.approvals);const target=roleValue(a.to);if(!recipients(role).includes(target))throw Error("This role cannot send to that reviewer.");
      const department=safeText(a.department,30) as keyof typeof categories;
      if(!departments.includes(department)||(role==="Employee"||role==="HOD")&&department!=="Development")throw Error("Choose an accessible department.");
      const category=safeText(a.category,80);
      if(category!=="Others"&&!(categories[department] as readonly string[]).includes(category))throw Error("Invalid approval category.");
      s.approvals.unshift({id,title:safeText(a.title,100),detail:safeText(a.detail,500),department,category,from:role,to:target,status:"Pending"});break;
    }
    case "review": {
      const record=s.approvals.find(x=>x.id===a.id);
      if(!record||record.to!==role||record.status!=="Pending")throw Error("This request cannot be reviewed by this role.");
      if(!["Approved","Changes requested","Declined"].includes(a.status as string))throw Error("Invalid decision.");
      record.status=a.status as RequestStatus;record.feedback=safeText(a.feedback,500);break;
    }
    case "task": {
      full(s.tasks);
      const owner=roleValue(a.owner??role);
      if(owner!==role&&!(role==="Admin"||role==="CEO"||role==="HOD"&&owner==="Employee"))throw Error("You cannot assign that task.");
      s.tasks.unshift({id,title:safeText(a.title,100),owner,project:"Workframe sample project",done:false});break;
    }
    case "complete": {
      const t=s.tasks.find(x=>x.id===a.id);if(!t||t.owner!==role||t.done)throw Error("Only the assigned role can complete this task.");t.done=true;break;
    }
    case "message": {
      full(s.messages);const room=a.room as DemoMessage["room"];if(!roomsFor(role).includes(room))throw Error("This conversation is not available.");
      s.messages.push({id,from:role,room,text:safeText(a.text,500)});break;
    }
    case "meeting": {
      if(role==="Employee")throw Error("Only management can schedule a demo meeting.");full(s.meetings);
      const date=safeText(a.date,10),time=safeText(a.time,5);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||Number.isNaN(Date.parse(date+"T"+time+":00Z")))throw Error("Choose a valid date and time.");
      if(!Array.isArray(a.participants))throw Error("Choose participants.");
      const participants=[...new Set([role,...a.participants.map(roleValue)])];if(role==="HOD"&&participants.some(r=>r!=="Employee"&&r!=="HOD"))throw Error("Only department members can join this demo meeting.");
      s.meetings.unshift({id,title:safeText(a.title,100),date,time,organizer:role,participants});break;
    }
    case "announcement": {
      if(role!=="Admin"&&role!=="CEO")throw Error("Only Admin or CEO can publish announcements.");full(s.announcements);
      s.announcements.unshift({id,title:safeText(a.title,100),body:safeText(a.body,500),from:role,read:[]});break;
    }
    case "acknowledge": {const n=s.announcements.find(x=>x.id===a.id);if(!n)throw Error("Announcement not found.");if(!n.read.includes(role))n.read.push(role);break;}
    default: throw Error("Unsupported demo action.");
  }
  return s;
}
