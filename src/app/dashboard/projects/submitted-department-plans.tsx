import Link from "next/link";
import { departmentNames } from "../connect/model";
import { taskDateLabel, taskStatusLabel } from "../task-status";

type SubmittedPlan = {
  id: string;
  department: string;
  period_kind: string;
  period_start: string;
  title: string;
  summary: string;
  submitted_by?: string | null;
  department_plan_items: {
    id: string;
    title: string;
    owner: string;
    due_date: string | null;
    status: string;
    department_plan_item_completion_events?: { employee_id: string; reported_at: string }[];
  }[];
  department_plan_attachments: { id: string; filename: string }[];
};

type Submitter = { display_name: string; role: string };

export function SubmittedDepartmentPlans({ plans, submitters }: {
  plans: SubmittedPlan[];
  submitters: Record<string, Submitter>;
}) {
  return <>
    {plans.map((plan) => {
      const label = departmentNames[plan.department] ?? plan.department;
      const submitter = submitters[plan.submitted_by ?? ""];
      return <article id={`plan-${plan.id}`} className="eba-plans__card eba-submitted-plan" aria-label={label + " plan"} key={plan.id}>
        <div className="eba-plans__card-heading">
          <h3>{plan.title}</h3><span className="eba-plans__status">Submitted</span>
        </div>
        <p className="eba-submitted-plan__meta"><span>{submitter?.display_name ?? "Team member"} · {submitter?.role ?? "role unavailable"}</span><span>{label}</span><span>{plan.period_kind} · {plan.period_start}</span></p>
        <div className="eba-submitted-plan__table-wrap">
          <table className="eba-submitted-plan__table"><thead><tr><th scope="col">Task</th><th scope="col">Assignee</th><th scope="col">Due date</th><th scope="col">Status</th></tr></thead>
            <tbody>{plan.department_plan_items.length ? plan.department_plan_items.map((item) => <tr id={`task-${item.id}`} key={item.id}><td>{item.title}</td><td>{item.owner}</td><td>{taskDateLabel(item.due_date)}</td><td><span className="eba-submitted-plan__badge">{taskStatusLabel(item.status)}</span></td></tr>) : <tr><td colSpan={4}>No tasks listed.</td></tr>}</tbody>
          </table>
        </div>
        {(plan.summary || plan.department_plan_attachments.length > 0) && <details className="eba-submitted-plan__details">
          <summary>View details</summary>
          {plan.summary && <p><strong>Summary</strong><br />{plan.summary}</p>}
          {plan.department_plan_attachments.length > 0 && <ul aria-label="Plan attachments">{plan.department_plan_attachments.map(({ id, filename }) => <li key={id}><Link href={`/dashboard/projects/attachments/${id}`}>{filename}</Link></li>)}</ul>}
        </details>}
      </article>;
    })}
  </>;
}
