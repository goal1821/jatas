import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceProvider } from "@/components/workspace";
import "./globals.css";

export const metadata: Metadata = {
  title: "JATAS · Application workspace",
  description:
    "Track applications, interviews and offers with a clear view of your job search.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Suspense
          fallback={<div className="loading-screen">Opening workspace…</div>}
        >
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </Suspense>
      </body>
    </html>
  );
}
