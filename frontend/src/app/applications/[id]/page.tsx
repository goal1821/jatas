"use client";

import { useParams } from "next/navigation";
import ApplicationDetail from "@/components/application-detail";

export default function ApplicationPage() {
  const { id } = useParams<{ id: string }>();
  return <ApplicationDetail id={id} />;
}
