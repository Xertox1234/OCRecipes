import { useEffect, useRef, useState } from "react";

import {
  call,
  problemOf,
  problemText,
  readLogin,
  readMe,
  readVerify,
  safeNext,
  type Problem,
} from "../lib/session";
import {
  Field,
  Notice,
  Submit,
  useHydrated,
  type Submitted,
} from "./form-bits";

type Step =
  | { name: "details" }
  | { name: "code"; challenge: string; emailHint: string };

const looksLikeEmail = (text: string) => /^\S+@\S+\.\S+$/.test(text.trim());

/**
 * Sign in with an email or username and a password; a two-step account is
 * then asked for the emailed code on the same page. The sign-in itself is a
 * cookie the API sets: nothing here ever holds a token.
 */
export default function SignInForm() {
  const hydrated = useHydrated();
  // Until the first "am I signed in?" has answered, nothing may be sent: a
  // late "no" for an old cookie would clear the one a new sign-in just set.
  const [checked, setChecked] = useState(false);
  const [step, setStep] = useState<Step>({ name: "details" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  // Its own flag, not "the last problem": sending the link can fail too, and
  // the form must still be there to try again.
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const leave = () => {
    const next = new URLSearchParams(window.location.search).get("next");
    window.location.assign(safeNext(next, window.location.origin));
  };

  useEffect(() => {
    let live = true;
    void call("GET", "/api/auth/me").then((reply) => {
      if (!live) return;
      if (readMe(reply).kind === "user") leave();
      else setChecked(true);
    });
    return () => {
      live = false;
    };
  }, []);

  // A new step is a new screen for someone who cannot see it: move to its
  // heading so it is read out.
  useEffect(() => {
    if (step.name === "code") headingRef.current?.focus();
  }, [step.name]);

  const start = () => {
    setBusy(true);
    setProblem(null);
    setInfo(null);
  };

  /** The cookie is the sign-in: believe it only once the API accepts it. */
  const finish = async () => {
    const me = readMe(await call("GET", "/api/auth/me"));
    if (me.kind === "user") return leave();
    setBusy(false);
    setProblem(me.kind === "problem" ? me.problem : "setup");
  };

  const submitDetails = async (event: Submitted) => {
    event.preventDefault();
    if (busy) return;
    start();
    setNeedsConfirm(false);
    const outcome = readLogin(
      await call("POST", "/api/auth/login", {
        username: identifier.trim(),
        password,
      }),
    );
    if (outcome.kind === "signed_in") return finish();
    setBusy(false);
    if (outcome.kind === "code") {
      setPassword("");
      setCode("");
      setStep({
        name: "code",
        challenge: outcome.challenge,
        emailHint: outcome.emailHint,
      });
      if (!outcome.codeSent) {
        setInfo(
          "We didn’t send a new code just now. Use the last one we emailed, or wait a minute and ask for a new one.",
        );
      }
      return;
    }
    if (outcome.problem === "email_not_verified") {
      setConfirmEmail(looksLikeEmail(identifier) ? identifier.trim() : "");
      setNeedsConfirm(true);
    }
    setProblem(outcome.problem);
  };

  const submitCode = async (event: Submitted) => {
    event.preventDefault();
    if (busy || step.name !== "code") return;
    start();
    const outcome = readVerify(
      await call("POST", "/api/auth/mfa/verify", {
        challenge: step.challenge,
        secondFactor: { code: code.trim() },
      }),
    );
    if (outcome.kind === "signed_in") return finish();
    setBusy(false);
    if (outcome.problem === "code_expired") setStep({ name: "details" });
    setProblem(outcome.problem);
  };

  const sendNewCode = async () => {
    if (busy || step.name !== "code") return;
    start();
    const reply = await call("POST", "/api/auth/mfa/email/resend", {
      challenge: step.challenge,
    });
    setBusy(false);
    if (reply.status === 200) return setInfo("We’ve emailed you a new code.");
    const why = problemOf(reply);
    if (why === "code_expired") setStep({ name: "details" });
    setProblem(why);
  };

  const sendConfirmLink = async (event: Submitted) => {
    event.preventDefault();
    if (busy) return;
    start();
    const reply = await call("POST", "/api/auth/resend-verification", {
      email: confirmEmail.trim(),
    });
    setBusy(false);
    if (reply.status === 200) {
      return setInfo(
        "If that account needs confirming, we’ve sent a new link. Open it, then sign in here.",
      );
    }
    setProblem(problemOf(reply));
  };

  const ready = hydrated && checked;
  const notices = (
    <>
      <Notice tone="problem">{problem ? problemText(problem) : null}</Notice>
      <Notice tone="info">{info}</Notice>
    </>
  );

  if (step.name === "code") {
    return (
      <div className="form-card">
        <h1 ref={headingRef} tabIndex={-1}>
          Enter your code
        </h1>
        <p className="muted">We emailed a 6-digit code to {step.emailHint}.</p>
        <form method="post" noValidate onSubmit={submitCode}>
          <Field
            id="code"
            label="6-digit code"
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={setCode}
          />
          {notices}
          <Submit
            ready={ready}
            busy={busy}
            label="Sign In"
            busyLabel="Signing in…"
          />
        </form>
        <div className="form-links">
          <button
            className="link-button"
            type="button"
            disabled={busy}
            onClick={sendNewCode}
          >
            Send a new code
          </button>
          <button
            className="link-button"
            type="button"
            disabled={busy}
            onClick={() => {
              setProblem(null);
              setInfo(null);
              setStep({ name: "details" });
            }}
          >
            Use a different account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="form-card">
      <h1>Sign in</h1>
      <form method="post" noValidate onSubmit={submitDetails}>
        <Field
          id="username"
          label="Email or username"
          type="text"
          autoComplete="username"
          value={identifier}
          onChange={setIdentifier}
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        {notices}
        <Submit
          ready={ready}
          busy={busy}
          label="Sign In"
          busyLabel="Signing in…"
        />
      </form>
      {needsConfirm ? (
        <form
          className="form-aside"
          method="post"
          noValidate
          onSubmit={sendConfirmLink}
        >
          <Field
            id="confirm-email"
            label="Your account’s email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={confirmEmail}
            onChange={setConfirmEmail}
          />
          <button className="btn btn-quiet" type="submit" disabled={busy}>
            Send the link again
          </button>
        </form>
      ) : null}
      <div className="form-links">
        <a className="text-link" href="/forgot-password">
          Forgot your password?
        </a>
      </div>
      <p className="muted form-foot">
        New to OCRecipes? Accounts are created in the app.
      </p>
    </div>
  );
}
