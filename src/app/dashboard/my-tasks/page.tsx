import { redirect } from "next/navigation";

export default async function MyTasksPage() {
  redirect("/dashboard/projects");
}
