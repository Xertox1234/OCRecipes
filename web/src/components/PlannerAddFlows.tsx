// The add pane's two AI flows (slice S4): Simple Entry (type a dish, check
// what was counted, add it) and Suggest a meal (three ideas for the slot).
// Each request costs money, so nothing here is sent on its own: only a click
// or Enter starts one.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { NUTRITION_CAPS } from "@shared/constants/nutrition";
import { MEAL_LABELS, type MealType } from "@shared/lib/meal-plan/items";
import {
  MAX_ROW_QUANTITY,
  entryTotals,
  exceedsCaps,
  formatTotalsLine,
  isAtMinimum,
  rowAmountLabel,
  rowCaption,
  stepRow,
  suggestionsFor,
  toEntryRows,
  type EntryRow,
  type EntryTotals,
} from "@shared/lib/meal-plan/simple-entry";
import type { MealSuggestion } from "@shared/types/meal-suggestions";

import {
  DISH_NAME_MAX,
  aiProblemText,
  canEstimate,
  remainingNote,
  suggestionLine,
  type PickWords,
  type AiAction,
} from "../lib/planner";
import { ApiProblem, useEstimateFood } from "../lib/planner-data";
import { ChevronLeft } from "./planner-icons";

const problemText = (action: AiAction, error: unknown) =>
  aiProblemText(
    action,
    error instanceof ApiProblem ? error.reply : { status: 500, body: null },
  );

/** Escape inside a flow goes one step back, to the add menu, not out of the pane. */
function backOnEscape(onBack: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onBack();
  };
}

function FlowHead(props: {
  id: string;
  title: string;
  /** False when the flow puts focus somewhere better (its text box). */
  takesFocus: boolean;
  /** "Other ways to add", or to change when the pane changes a meal. */
  backLabel: string;
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { takesFocus } = props;
  // The menu the click came from is gone: focus moves to what replaced it.
  useEffect(() => {
    if (takesFocus) heading.current?.focus();
  }, [takesFocus]);
  return (
    <div className="plan-flow-head">
      <h3 id={props.id} ref={heading} tabIndex={-1}>
        {props.title}
      </h3>
      <button type="button" className="plan-flow-back" onClick={props.onBack}>
        <ChevronLeft size={14} />
        {props.backLabel}
      </button>
    </div>
  );
}

// --- Suggest a meal ---------------------------------------------------------

export function SuggestFlow(props: {
  meal: MealType;
  pending: boolean;
  error: unknown;
  data: { suggestions: MealSuggestion[]; remainingToday: number } | undefined;
  /** The suggestion on its way into the plan (its place in the list). */
  addingIndex: number | null;
  locked: boolean;
  /** Adding a meal or changing one: the pane's words differ. */
  words: PickWords;
  backLabel: string;
  onRetry: () => void;
  onPick: (suggestion: MealSuggestion, index: number) => void;
  onBack: () => void;
}) {
  const { data } = props;
  return (
    <section
      className="plan-flow"
      aria-labelledby="plan-suggest-heading"
      onKeyDown={backOnEscape(props.onBack)}
    >
      <FlowHead
        id="plan-suggest-heading"
        title="Suggest a meal"
        takesFocus
        backLabel={props.backLabel}
        onBack={props.onBack}
      />
      {props.pending ? (
        <div className="plan-pane-loading" aria-busy="true">
          <p className="plan-add-empty" role="status">
            Finding {MEAL_LABELS[props.meal].toLowerCase()} ideas that fit this
            day…
          </p>
          <div className="plan-block plan-block-row" />
          <div className="plan-block plan-block-row" />
          <div className="plan-block plan-block-row" />
        </div>
      ) : props.error ? (
        <div className="plan-error" role="alert">
          <p>{problemText("suggest", props.error)}</p>
          <button
            type="button"
            className="btn btn-quiet btn-small"
            onClick={props.onRetry}
          >
            Try Again
          </button>
        </div>
      ) : data ? (
        <>
          {data.suggestions.length === 0 ? (
            <p className="plan-add-empty">
              No ideas came back this time. Try again later.
            </p>
          ) : (
            <ul className="plan-rows">
              {data.suggestions.map((suggestion, index) => (
                <li key={suggestion.title + String(index)}>
                  <button
                    type="button"
                    className="plan-row plan-suggestion"
                    aria-disabled={props.locked}
                    onClick={() => props.onPick(suggestion, index)}
                  >
                    <span className="plan-row-text">
                      <span className="plan-suggestion-title">
                        {suggestion.title}
                      </span>
                      {suggestion.description ? (
                        <span className="plan-suggestion-about">
                          {suggestion.description}
                        </span>
                      ) : null}
                      <span className="plan-row-macros">
                        {props.addingIndex === index
                          ? props.words.busy
                          : suggestionLine(suggestion)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="plan-add-note">
            {props.words.pickNote} {remainingNote(data.remainingToday)}.
          </p>
        </>
      ) : null}
    </section>
  );
}

// --- Simple Entry -----------------------------------------------------------

const TOO_BIG =
  "That’s more than one entry can hold. Lower an amount and try again.";

export function SimpleEntryFlow(props: {
  meal: MealType;
  /** This entry is on its way into the plan. */
  adding: boolean;
  /** An add is on its way, here or elsewhere: nothing more may be sent. */
  locked: boolean;
  /**
   * Why the last add did not happen. Shown beside the Add button: above the
   * flow it would be out of sight under a long entry.
   */
  addProblem: string | null;
  words: PickWords;
  backLabel: string;
  /**
   * Set when the entry replaces a planned meal: that meal keeps its servings,
   * so there is nothing to choose. The note says so when it is not one.
   */
  keptServings?: { note: string | null };
  onAdd: (title: string, totals: EntryTotals, servings: number) => void;
  onBack: () => void;
}) {
  const [dish, setDish] = useState("");
  const [rows, setRows] = useState<EntryRow[] | null>(null);
  const [servings, setServings] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  const [extraText, setExtraText] = useState("");
  const [extraProblem, setExtraProblem] = useState<string | null>(null);
  /** The drink or side being estimated. */
  const [pendingExtra, setPendingExtra] = useState<string | null>(null);
  /** What a change to an amount did, for a screen reader. */
  const [said, setSaid] = useState("");
  const extraCount = useRef(0);

  const estimate = useEstimateFood();
  const extra = useEstimateFood();
  const waiting = estimate.isPending || extra.isPending;

  const dishInput = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const hasRows = rows !== null;
  // Opening the flow, and each step swap, removes what had focus: put it on
  // what replaced it. The flow opens on its text box, ready to type in.
  useEffect(() => {
    if (hasRows) reviewHeading.current?.focus();
    else dishInput.current?.focus();
  }, [hasRows]);

  const runEstimate = () => {
    if (!canEstimate(dish) || waiting || props.locked) return;
    setProblem(null);
    estimate.mutate(dish.trim(), {
      onSuccess: (items) => {
        if (items.length === 0) {
          setProblem(problemText("estimate", null));
          return;
        }
        const found = toEntryRows(items, { isExtra: false, idPrefix: "dish" });
        setRows(found);
        setServings(1);
        setExtraProblem(null);
        const { calories } = entryTotals(found);
        setSaid(
          `Estimated, ${calories} kcal, ${found.length} ${found.length === 1 ? "food" : "foods"}`,
        );
      },
      onError: (error) => setProblem(problemText("estimate", error)),
    });
  };

  const addExtra = (text: string, typed: boolean) => {
    const wanted = text.trim();
    if (!wanted || waiting || props.locked || !rows) return;
    setExtraProblem(null);
    setPendingExtra(wanted);
    extra.mutate(wanted, {
      onSuccess: (items) => {
        if (items.length === 0) {
          setExtraProblem(problemText("extra", null));
          return;
        }
        extraCount.current += 1;
        const added = toEntryRows(items, {
          isExtra: true,
          idPrefix: `extra-${extraCount.current}`,
          source: wanted,
        });
        setRows((old) => (old ? [...old, ...added] : old));
        if (typed) setExtraText("");
        setSaid(`Added ${wanted}`);
      },
      onError: (error) => setExtraProblem(problemText("extra", error)),
      onSettled: () => setPendingExtra(null),
    });
  };

  const stepAmount = (row: EntryRow, direction: 1 | -1) => {
    if (props.locked) return;
    const next = stepRow(row, direction);
    if (next?.quantity === row.quantity) return;
    setRows((old) =>
      old
        ? old.flatMap((r) => (r.id !== row.id ? [r] : next ? [next] : []))
        : old,
    );
    setSaid(
      next ? `${row.name}, ${rowAmountLabel(next)}` : `Removed ${row.name}`,
    );
    setProblem(null);
  };

  const changeServings = (delta: 1 | -1) => {
    if (props.locked) return;
    const next = Math.max(1, Math.min(MAX_ROW_QUANTITY, servings + delta));
    if (next === servings) return;
    setServings(next);
    setSaid(`${next} ${next === 1 ? "serving" : "servings"} on the plan`);
  };

  const totals = rows ? entryTotals(rows) : null;
  const add = () => {
    if (!rows?.length || !totals || waiting || props.locked) return;
    // The server refuses a serving past these; say why instead of failing.
    if (exceedsCaps(totals, NUTRITION_CAPS)) {
      setProblem(TOO_BIG);
      return;
    }
    setProblem(null);
    props.onAdd(dish, totals, servings);
  };

  // Escape goes one step back from the name step. With an estimate on
  // screen it would throw the entry away, so there it only empties the
  // "Something else" box; leaving takes the back link.
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (rows === null) props.onBack();
    else if (!waiting) setExtraText("");
  };

  const shownProblem = problem ?? props.addProblem;
  const mealLabel = MEAL_LABELS[props.meal];
  return (
    <section
      className="plan-flow"
      aria-labelledby="plan-entry-heading"
      onKeyDown={onEscape}
    >
      <FlowHead
        id="plan-entry-heading"
        title="Simple Entry"
        takesFocus={false}
        backLabel={props.backLabel}
        onBack={props.onBack}
      />
      <p className="sr-only" role="status">
        {said}
      </p>

      {rows === null || totals === null ? (
        <form
          className="plan-entry-name"
          onSubmit={(event) => {
            event.preventDefault();
            runEstimate();
          }}
        >
          <label className="plan-search">
            <span className="plan-add-label">Dish name</span>
            <input
              ref={dishInput}
              type="text"
              value={dish}
              maxLength={DISH_NAME_MAX}
              placeholder="e.g. two eggs on toast"
              autoComplete="off"
              aria-describedby="plan-entry-hint"
              onChange={(event) => {
                setDish(event.target.value);
                setProblem(null);
              }}
            />
          </label>
          <p id="plan-entry-hint" className="plan-add-note">
            We estimate the calories and macros. You check the amounts before
            anything is saved.
          </p>
          {shownProblem ? (
            <p className="plan-action-problem" role="alert">
              {shownProblem}
            </p>
          ) : null}
          <button
            type="submit"
            className="btn btn-primary btn-small"
            aria-disabled={!canEstimate(dish) || waiting || props.locked}
          >
            {estimate.isPending ? "Estimating…" : "Estimate"}
          </button>
        </form>
      ) : (
        <div className="plan-entry-review">
          <div className="plan-entry-title">
            <h4 ref={reviewHeading} tabIndex={-1}>
              {dish.trim()}
            </h4>
            <button
              type="button"
              className="plan-flow-back"
              aria-label="Edit dish name"
              onClick={() => {
                if (waiting || props.locked) return;
                setRows(null);
                setProblem(null);
              }}
            >
              Edit
            </button>
          </div>

          {rows.length === 0 ? (
            <p className="plan-add-empty">
              Nothing left in this entry. Add a food below, or edit the dish
              name.
            </p>
          ) : (
            <ul className="plan-entry-rows">
              {rows.map((row) => (
                <li key={row.id} className="plan-entry-row">
                  <span className="plan-row-text">
                    <span className="plan-entry-food">{row.name}</span>
                    <span className="plan-row-macros">
                      {rowAmountLabel(row)} · {rowCaption(row)}
                    </span>
                  </span>
                  <span className="plan-stepper">
                    <button
                      type="button"
                      aria-label={
                        isAtMinimum(row)
                          ? `Remove ${row.name}`
                          : `Less ${row.name}`
                      }
                      aria-disabled={props.locked}
                      onClick={() => stepAmount(row, -1)}
                    >
                      {isAtMinimum(row) ? "×" : "−"}
                    </button>
                    <button
                      type="button"
                      aria-label={`More ${row.name}`}
                      aria-disabled={props.locked}
                      onClick={() => stepAmount(row, 1)}
                    >
                      +
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="plan-entry-extras">
            <p id="plan-entry-extras" className="plan-add-label">
              Add a drink or side
            </p>
            <div
              className="plan-chips"
              role="group"
              aria-labelledby="plan-entry-extras"
            >
              {suggestionsFor(props.meal, rows).map((name) => (
                <button
                  key={name}
                  type="button"
                  className="plan-chip plan-chip-small"
                  aria-disabled={waiting || props.locked}
                  onClick={() => addExtra(name, false)}
                >
                  {pendingExtra === name ? "Adding…" : `+ ${name}`}
                </button>
              ))}
            </div>
            <form
              className="plan-entry-extra"
              onSubmit={(event) => {
                event.preventDefault();
                addExtra(extraText, true);
              }}
            >
              <label className="plan-search">
                <span className="sr-only">Something else</span>
                <input
                  type="text"
                  value={extraText}
                  maxLength={DISH_NAME_MAX}
                  placeholder="Something else"
                  autoComplete="off"
                  onChange={(event) => {
                    setExtraText(event.target.value);
                    setExtraProblem(null);
                  }}
                />
              </label>
              <button
                type="submit"
                className="btn btn-quiet btn-small"
                aria-disabled={
                  extraText.trim() === "" || waiting || props.locked
                }
              >
                {pendingExtra !== null && pendingExtra === extraText.trim()
                  ? "Adding…"
                  : "Add"}
              </button>
            </form>
            {extraProblem ? (
              <p className="plan-action-problem" role="alert">
                {extraProblem}
              </p>
            ) : null}
          </div>

          <div className="plan-entry-total">
            <p className="plan-entry-kcal">
              {totals.calories.toLocaleString("en-US")} kcal
              <span> per serving</span>
            </p>
            <p className="plan-row-macros">{formatTotalsLine(totals)}</p>
          </div>

          {props.keptServings ? (
            props.keptServings.note ? (
              <p className="plan-add-note">{props.keptServings.note}</p>
            ) : null
          ) : (
            <div className="plan-entry-servings">
              <span id="plan-entry-servings" className="plan-add-label">
                Servings on the plan
              </span>
              <span
                className="plan-stepper"
                role="group"
                aria-labelledby="plan-entry-servings"
              >
                <button
                  type="button"
                  aria-label="Fewer servings"
                  aria-disabled={servings <= 1 || props.locked}
                  onClick={() => changeServings(-1)}
                >
                  −
                </button>
                <span className="plan-stepper-value">{servings}</span>
                <button
                  type="button"
                  aria-label="More servings"
                  aria-disabled={servings >= MAX_ROW_QUANTITY || props.locked}
                  onClick={() => changeServings(1)}
                >
                  +
                </button>
              </span>
            </div>
          )}

          {shownProblem ? (
            <p className="plan-action-problem" role="alert">
              {shownProblem}
            </p>
          ) : null}
          <button
            type="button"
            className="btn btn-primary btn-small"
            aria-disabled={rows.length === 0 || waiting || props.locked}
            onClick={add}
          >
            {props.adding
              ? props.words.busy
              : props.keptServings
                ? `Change ${mealLabel.toLowerCase()} to this`
                : `Add to ${mealLabel}`}
          </button>
        </div>
      )}
    </section>
  );
}
