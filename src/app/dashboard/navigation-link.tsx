"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

function canPrefetch() {
  // Touch/existing constrained connections should spend data on the selected
  // route, not speculative requests alongside the actual navigation.
  const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
  return !connection?.saveData && !["slow-2g","2g","3g"].includes(connection?.effectiveType??"");
}
export function NavigationLink(props: ComponentProps<typeof Link>) {
  const [prefetch, setPrefetch] = useState<true | false>(false);
  const hint=()=>{if(canPrefetch())setPrefetch(true);};
  return <Link {...props} prefetch={prefetch}
    onMouseEnter={event=>{props.onMouseEnter?.(event);if(window.matchMedia("(hover: hover) and (pointer: fine)").matches)hint();}}
    onFocus={event=>{props.onFocus?.(event);if(event.currentTarget.matches(":focus-visible"))hint();}} />;
}
