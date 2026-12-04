import { useEffect, useState } from "react";

import {
  call,
  problemOf,
  problemText,
  readMe,
  signInUrl,
  type MeOutcome,
  type Problem,
} from "../lib/session";
import { Notice } from "./form-bits";

type View = { kind: "checking" } | Exclude<MeOutcome, { kind: "signed_out" }>;

/**
 * Where a sign-in lands until the planner exists: who is signed in, and a way
 * to sign out of this browser. Shown only to a signed-in person; anyone else
 * is sent to the sign-in page.
 */
export default function AccountPanel() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [signOutProblem, setSignOutProblem] = useState<Problem | null>(null);

  const check = async () => {
    setView({ kind: "checking" });
    const me = readMe(await call("GET", "/api/auth/me"));
    if (me.kind === "signed_out") {
      const here = `${window.location.pathname}${window.location.search}`;
      return window.location.replace(signInUrl(here));
    }
    setView(me);
  };

  useEffect(() => {
    void check();
  }, []);

  // The cookie is HttpOnly, so only the API can clear it: a failure here must
  // be shown, because the person is still signed in.
  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    setSignOutProblem(null);
    const reply = await call("POST", "/api/auth/web/sign-out");
    if (reply.status === 200) return window.location.assign("/sign-in");
    setBusy(false);
    setSignOutProblem(problemOf(reply));
  };

  if (view.kind === "checking") {
    return (
      <div className="form-card" aria-busy="true">
        <h1>Your account</h1>
        <p className="muted" role="status">
          Checking your sign-in…
        </p>
      </div>
    );
  }

  if (view.kind === "problem") {
    return (
      <div className="form-card">
        <h1>Your account</h1>
        <Notice tone="problem">{problemText(view.problem)}</Notice>
        <button className="btn btn-quiet" type="button" onClick={check}>
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="form-card">
      <h1>Your account</h1>
      <p className="lead">
        Signed in as <strong>{view.username}</strong>
        {view.email ? <span className="muted"> ({view.email})</span> : null}
      </p>
      <p className="muted">
        Your meal plan is coming to this site. Until then, everything is in the
        app.
      </p>
      <Notice tone="problem">
        {signOutProblem ? problemText(signOutProblem) : null}
      </Notice>
      <button
        className="btn btn-quiet"
        type="button"
        disabled={busy}
        onClick={signOut}
      >
        {busy ? "Signing out…" : "Sign Out"}
      </button>
      <p className="muted form-foot">
        This signs out this browser only. Your phone stays signed in.
      </p>
    </div>
  );
}
