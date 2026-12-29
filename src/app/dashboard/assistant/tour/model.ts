export type TourRole = "CEO" | "Admin" | "HOD" | "Employee";
export type TourStep = { key: string; title: string; description: string; href: string; target: string };

export function tourSteps(role: TourRole): TourStep[] {
  const approvals = {
    Employee: "Send a request to your HOD, Admin or CEO and follow its decision here.",
    HOD: "Review requests assigned to you, give feedback, and send your own approvals to Admin or CEO.",
    Admin: "Review requests assigned to you, attach feedback, and send your own approvals to the CEO.",
    CEO: "Review the requests assigned to you, make decisions and add feedback.",
  };
  const steps: TourStep[] = [
    {key:"focus",title:"Today’s Focus",description:"Here’s where you’ll see what needs your attention today.",href:"/dashboard",target:"[data-tour-target='focus']"},
    {key:"tasks",title:"My Tasks",description:role==="Employee"?"Priority Work shows tasks assigned to you. Open Projects to manage your own tasks and update progress.":"Priority Work shows work assigned to you. Open Projects to manage your own tasks and permitted assignments.",href:"/dashboard/projects",target:"[data-tour-target='tasks']"},
    {key:"messages",title:"Messages",description:"Read company and department chats you can access, send direct messages, files or voice notes.",href:"/dashboard/connect",target:"[data-tour-target='messages']"},
    {key:"approvals",title:"Approvals",description:approvals[role],href:"/dashboard/approvals",target:"[data-tour-target='approvals']"},
  ];
  if(role!=="Employee") steps.push({key:"projects",title:role==="HOD"?"Department projects":role==="Admin"?"Manage projects":"Project overview",description:role==="HOD"?"Manage your department’s assigned work and submit department plans.":role==="Admin"?"View department plans and manage authorized project work.":"View submitted department plans and track the work you have access to.",href:"/dashboard/projects",target:"[data-tour-target='projects']"});
  return steps;
}
export type Rect = { x:number; y:number; width:number; height:number };
export function placeTour(target:Rect, viewport:{width:number;height:number}, panel:{width:number;height:number}):{panel:Rect; robot:{x:number;y:number}; spotlight:Rect} {
  const margin=12,gap=10, maxX=Math.max(margin,viewport.width-panel.width-margin), maxY=Math.max(margin,viewport.height-panel.height-margin);
  const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
  const spot:Rect={x:clamp(target.x-4,4,viewport.width-4),y:clamp(target.y-4,4,viewport.height-4),width:0,height:0};
  spot.width=Math.max(0,Math.min(target.x+target.width+4,viewport.width-4)-spot.x);
  spot.height=Math.max(0,Math.min(target.y+target.height+4,viewport.height-4)-spot.y);
  const right=spot.x+spot.width+gap,left=spot.x-panel.width-gap,bottom=spot.y+spot.height+gap,top=spot.y-panel.height-gap;
  const centeredX=clamp(spot.x+(spot.width-panel.width)/2,margin,maxX);
  const centeredY=clamp(spot.y+(spot.height-panel.height)/2,margin,maxY);
  let x=centeredX,y=bottom;
  if(right<=maxX){x=right;y=centeredY;}
  else if(left>=margin){x=left;y=centeredY;}
  else if(bottom<=maxY){y=bottom;}
  else if(top>=margin){y=top;}
  else {y=bottom<=viewport.height/2?margin:maxY;}
  const box={x:clamp(x,margin,maxX),y:clamp(y,margin,maxY),width:panel.width,height:panel.height};
  return {panel:box,robot:{x:box.x+8,y:box.y+5},spotlight:spot};
}
