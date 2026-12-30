import type { Metadata } from "next";
import { DemoWorkspace } from "./workspace";
import "./workframe.css";

export const metadata: Metadata = {
  title: "Workframe | Interactive company workspace",
  description: "Explore a fictional company workspace with tasks, approvals, conversations and meetings.",
  manifest: null,
  appleWebApp: null,
  icons: {icon:"/workframe.svg"},
  robots: { index:false, follow:false },
};
export default function DemoPage(){return <DemoWorkspace/>;}
