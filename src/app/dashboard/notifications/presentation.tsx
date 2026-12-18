import { DashboardIcon } from "../navigation";
import type { NotificationCategory } from "./category-model";

const icons: Record<NotificationCategory, string> = {
  message: "M4 5h16v12H8l-4 3V5m4 4h8m-8 4h5",
  approval: "M8 4h8l3 3v13H5V4h3m1 7 2 2 4-4",
  task: "M5 5h14v15H5zM8 9l1.5 1.5L12 8m-4 7h8",
  meeting: "M4 6h16v14H4zM8 3v6m8-6v6M4 10h16",
  game: "M7 8h10a4 4 0 0 1 3.8 5.2l-.7 2.2a2 2 0 0 1-3.2 1l-2-1.5h-4l-2 1.5a2 2 0 0 1-3.2-1L5 13.2A4 4 0 0 1 7 8m1 3h3m-1.5-1.5v3M15 11h.01M17 13h.01",
  announcement: "M4 11v2h3l9 5V6l-9 5H4m3 2 2 5h3l-2-4m10-5 2-2m-2 8 2 2",
  recognition: "m12 3 2.3 5 5.5.7-4 3.8 1 5.5-4.8-2.7-4.8 2.7 1-5.5-4-3.8L9.7 8 12 3",
  client: "M4 20V7l8-4 8 4v13M8 20v-6h8v6M8 9h.01M16 9h.01",
  hub: "M4 5h16v14H4zM8 9h8m-8 4h5",
};

export function NotificationCategoryIcon({ category }: { category: NotificationCategory }) {
  return <DashboardIcon path={icons[category]} />;
}
