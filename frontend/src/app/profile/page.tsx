"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, type Candidate } from "@/lib/api";
import { RecordForm, type Field } from "@/components/forms";
import { PageHeading, useWorkspace } from "@/components/workspace";

const fields: Field[] = [
  { key: "full_name", label: "Full name", required: true },
  { key: "email", label: "Email", type: "email", required: true },
  { key: "undergraduate_major", label: "Undergraduate major" },
];

export default function ProfilePage() {
  const { profile, profileLoading, refreshProfile } = useWorkspace();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState<number | null>(null);
  const [success, setSuccess] = useState("");
  return (
    <>
      <PageHeading title="My profile" description="Your personal details, connected to your job search.">
        <button className="primary" disabled={profileLoading} onClick={() => { setVersion(profile?.version ?? null); setEditing(true); }}>
          {profile ? "Edit profile" : "Create profile"}
        </button>
      </PageHeading>
      {success && <div className="toast" role="status">{success}</div>}
      {profileLoading ? (
        <div className="loading" role="status">Loading your profile…</div>
      ) : profile ? (
        <section className="panel profile-panel" aria-label="My personal details">
          <div className="profile-heading">
            <span className="profile-avatar large" aria-hidden="true">{profile.full_name.charAt(0).toUpperCase()}</span>
            <div><h2>{profile.full_name}</h2><p>Your job search workspace</p></div>
          </div>
          <dl className="profile-details">
            <div><dt>Full name</dt><dd>{profile.full_name}</dd></div>
            <div><dt>Email</dt><dd>{profile.email}</dd></div>
            <div><dt>Undergraduate major</dt><dd>{profile.undergraduate_major || "Not added yet"}</dd></div>
          </dl>
        </section>
      ) : (
        <section className="panel empty"><h2>Make this workspace yours</h2><p>Create your profile to start tracking applications, interviews and offers.</p></section>
      )}
      {editing && (
        <RecordForm
          title={profile ? "Edit profile" : "Create profile"}
          fields={fields}
          initial={profile || {}}
          onClose={() => setEditing(false)}
          onRefresh={profile ? async () => {
            const latest = await api<Candidate>(`/candidates/${profile.id}`);
            setVersion(latest.version);
            return latest;
          } : undefined}
          onSave={async (values) => {
            const saved = await api<Candidate>(profile ? `/candidates/${profile.id}` : "/candidates", {
              method: profile ? "PATCH" : "POST",
              body: JSON.stringify({ ...values, ...(profile ? { expected_version: version ?? profile.version } : {}) }),
            });
            setSuccess("Your profile has been saved.");
            refreshProfile();
            router.replace(`/profile?candidate_id=${saved.id}`);
          }}
        />
      )}
    </>
  );
}
