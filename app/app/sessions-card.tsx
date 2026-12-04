"use client";
// Prompt 03: "Sign out everywhere", in every user's own profile. Ends every session of this account on every device
// (POST /api/auth/logout-all, server-side), then returns to the sign-in page for the person's role.
import { useState } from "react";
import { PORTALS } from "./portals";
import { api, Btn, Card, goTo, Msg } from "./ui";

export function SignOutEverywhere({ role }: { role: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    if (!confirm("Sign out of every device, including this one?")) return;
    setBusy(true); setErr("");
    try { await api("/api/auth/logout-all", { method: "POST" }); goTo(role === "admin" ? PORTALS.admin : role === "instructor" ? PORTALS.instructor : PORTALS.student); }
    catch { setErr("Could not sign you out everywhere. Please try again."); setBusy(false); }
  };
  return (
    <Card title="Devices and sessions">
      <p className="text-sm text-ink/70">Lost a phone, or signed in on a shared computer? This signs you out of every device where you are signed in, including this one. You can sign in again with a new email link.</p>
      <div className="mt-3"><Btn kind="ghost" disabled={busy} onClick={go}>{busy ? "Signing out…" : "Sign out everywhere"}</Btn></div>
      <Msg text={err} kind="error" />
    </Card>
  );
}
