import { useEffect, useRef, useState } from "react";

import {
  newPasswordProblem,
  passwordMessage,
} from "@shared/constants/password-policy";

import { call, problemOf, problemText, type Problem } from "../lib/session";
import {
  Field,
  Notice,
  Submit,
  useHydrated,
  type Submitted,
} from "./form-bits";

type Step = "email" | "reset" | "done";

/**
 * Forgot password: an email, then the emailed code and a new password. Both
 * API routes are public and unchanged; a reset does not sign anyone in.
 */
export default function ForgotPasswordForm() {
  const ready = useHydrated();
  const [step, setStep] = useState<Step>("email");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // A password rule checked here, before the server spends one of the code's
  // tries on a password it would refuse anyway.
  const [passwordIssue, setPasswordIssue] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new step is a new screen for someone who cannot see it.
  useEffect(() => {
    if (step !== "email") headingRef.current?.focus();
  }, [step]);

  const start = () => {
    setBusy(true);
    setProblem(null);
    setPasswordIssue(null);
  };

  const submitEmail = async (event: Submitted) => {
    event.preventDefault();
    if (busy) return;
    start();
    const reply = await call("POST", "/api/auth/forgot-password", {
      email: email.trim(),
    });
    setBusy(false);
    if (reply.status === 200) return setStep("reset");
    setProblem(problemOf(reply));
  };

  const submitReset = async (event: Submitted) => {
    event.preventDefault();
    if (busy) return;
    const issue = newPasswordProblem(newPassword);
    if (issue) {
      setProblem(null);
      return setPasswordIssue(passwordMessage(issue));
    }
    start();
    const reply = await call("POST", "/api/auth/reset-password", {
      email: email.trim(),
      code: code.trim(),
      newPassword,
    });
    setBusy(false);
    if (reply.status === 200) {
      setNewPassword("");
      return setStep("done");
    }
    setProblem(problemOf(reply));
  };

  const shown = passwordIssue ?? (problem ? problemText(problem) : null);

  if (step === "done") {
    return (
      <div className="form-card">
        <h1 ref={headingRef} tabIndex={-1}>
          Password changed
        </h1>
        <p className="muted">
          You can now sign in with your new password. Anywhere you were signed
          in before has been signed out.
        </p>
        <a className="btn btn-primary btn-block" href="/sign-in">
          Sign In
        </a>
      </div>
    );
  }

  if (step === "reset") {
    return (
      <div className="form-card">
        <h1 ref={headingRef} tabIndex={-1}>
          Choose a new password
        </h1>
        <p className="muted">
          If an account uses {email.trim()}, we’ve emailed it a 6-digit code.
        </p>
        <form method="post" noValidate onSubmit={submitReset}>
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
          <Field
            id="new-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters."
            value={newPassword}
            onChange={setNewPassword}
          />
          <Notice tone="problem">{shown}</Notice>
          <Submit
            ready={ready}
            busy={busy}
            label="Change Password"
            busyLabel="Changing…"
          />
        </form>
        <div className="form-links">
          <button
            className="link-button"
            type="button"
            disabled={busy}
            onClick={() => {
              setProblem(null);
              setPasswordIssue(null);
              setCode("");
              setStep("email");
            }}
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="form-card">
      <h1>Forgot your password?</h1>
      <p className="muted">
        Enter your account’s email and we’ll send you a code to choose a new
        one.
      </p>
      <form method="post" noValidate onSubmit={submitEmail}>
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={setEmail}
        />
        <Notice tone="problem">{shown}</Notice>
        <Submit
          ready={ready}
          busy={busy}
          label="Send Code"
          busyLabel="Sending…"
        />
      </form>
      <div className="form-links">
        <a className="text-link" href="/sign-in">
          Back to sign in
        </a>
      </div>
    </div>
  );
}
