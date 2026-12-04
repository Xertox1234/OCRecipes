import { useEffect, useState, type ReactNode } from "react";

/** All a submit handler needs from the event. */
export type Submitted = { preventDefault: () => void };

/**
 * False in the built HTML and until React has taken over the page. A form is
 * in the HTML before its script runs; its submit button stays locked until
 * then, so a quick press cannot send the fields the browser's own way.
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

interface FieldProps {
  id: string;
  label: string;
  type: "text" | "email" | "password";
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: "numeric" | "email";
  maxLength?: number;
  hint?: string;
  autoFocus?: boolean;
}

/** A labelled text field. The label is a real <label>, above the field. */
export function Field(props: FieldProps) {
  const hintId = props.hint ? `${props.id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        name={props.id}
        type={props.type}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        aria-describedby={hintId}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={props.autoFocus}
        required
      />
      {props.hint ? (
        <p className="field-hint" id={hintId}>
          {props.hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The place a form's answer appears. It is always in the page, so a screen
 * reader announces whatever is put into it: a problem at once (`alert`),
 * anything else when it is next quiet (`status`).
 */
export function Notice(props: {
  tone: "problem" | "info";
  children: ReactNode;
}) {
  const filled = props.children !== null && props.children !== undefined;
  return (
    <div
      className={filled ? `notice notice-${props.tone}` : undefined}
      role={props.tone === "problem" ? "alert" : "status"}
    >
      {props.children}
    </div>
  );
}

/** The form's main button: locked while a request is out. */
export function Submit(props: {
  busy: boolean;
  ready: boolean;
  label: string;
  busyLabel: string;
}) {
  return (
    <button
      className="btn btn-primary btn-block"
      type="submit"
      disabled={!props.ready || props.busy}
    >
      {props.busy ? props.busyLabel : props.label}
    </button>
  );
}
