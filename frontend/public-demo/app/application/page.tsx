"use client";

import { useSearchParams } from "next/navigation";
import ApplicationDetail from "@/components/application-detail";

export default function ApplicationPage() {
  const id = useSearchParams().get("id");
  return id ? (
    <ApplicationDetail id={id} />
  ) : (
    <p>Select an application from the Applications page.</p>
  );
}
