export type NotificationShape={employee_task_completion_event_id?:number|null;department_task_completion_event_id?:number|null;workflow_event_id?:number|null;workflow_notification_events?:{event_type:string;target_path:string}|null;task_reminder_id?:number|null;game_room_id?:string|null;calendar_occurrence_id?:string|null;client_message_id?:number|null;approval_id?:string|null;conversation_id?:string|null;is_mention?:boolean};
export function notificationDestination(item:NotificationShape,task?:{id:string;recordType:"employee_task"|"department_plan";href:string}){
 if(item.employee_task_completion_event_id||item.department_task_completion_event_id){return {title:"Task completed",href:task?.href??"/dashboard/projects"}}
 if(item.workflow_event_id&&item.workflow_notification_events){const event=item.workflow_notification_events;const labels:Record<string,string>={plan_submitted:"Department plan submitted",task_assigned:"New task assigned",announcement_published:"New announcement",meeting_changed:"Meeting invitation updated",meeting_withdrawn:"Meeting invitation withdrawn",game_response:"Game challenge response"};return {title:labels[event.event_type]??"Hub update",href:event.target_path.startsWith("/dashboard")?event.target_path:"/dashboard"}}
 if(item.task_reminder_id)return {title:"Task deadline reminder",href:"/dashboard/projects"};
 if(item.game_room_id)return {title:"You have a game challenge",href:`/dashboard/games?room=${encodeURIComponent(item.game_room_id)}`};
 if(item.calendar_occurrence_id)return {title:"Meeting update",href:`/dashboard/calendar?meeting=${encodeURIComponent(item.calendar_occurrence_id)}`};
 if(item.approval_id)return {title:"Approval request update",href:`/dashboard/approvals?request=${encodeURIComponent(item.approval_id)}`};
 if(item.client_message_id)return {title:"New client message",href:"/dashboard/clients?tab=messages"};
 if(item.conversation_id)return {title:item.is_mention?"You were mentioned in Messages":"New direct message",href:`/dashboard/connect?chat=${encodeURIComponent(item.conversation_id)}`};
 return {title:"Hub update",href:"/dashboard"};
}
