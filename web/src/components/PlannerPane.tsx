// The planner's right-hand pane: the day that was clicked, one planned meal,
// or the add pane for a slot (PlannerAddPane.tsx, slice S3). Since slice S2 a
// meal can be confirmed as eaten, given to someone else, or removed; since
// slice S5 it can become another dish ("Change this meal"), picked in the add
// pane, keeping its day, servings and who it is for.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  ALLERGENS_NOT_CHECKED,
  getItemFamilyInfo,
} from "@shared/lib/meal-plan/family";
import {
  formatSheetDayLabel,
  itemTitle,
  type GridFamily,
} from "@shared/lib/meal-plan/grid";
import {
  computeItemMacros,
  formatMacroLine,
  MEAL_LABELS,
  type MealType,
} from "@shared/lib/meal-plan/items";
import type { Allergy } from "@shared/schema";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import {
  actionProblemText,
  addedText,
  addStep,
  audienceOptions,
  canChangeMeal,
  changedText,
  confirmControl,
  dayHeading,
  daySections,
  dayTotals,
  imageSrc,
  ringFraction,
  UPGRADE_NOTE,
  type AudienceChoice,
  type MealAction,
  type Pane,
  type Plan,
  type Selection,
} from "../lib/planner";
import {
  ApiProblem,
  useAddItem,
  useChangeItem,
  useConfirmItem,
  useRemoveItem,
  useSetAudience,
} from "../lib/planner-data";
import PlannerAddPane from "./PlannerAddPane";
import { CheckCircle, ChevronLeft, Circle, Plus } from "./planner-icons";

export type Goal =
  | { state: "known"; calories: number }
  | { state: "loading" | "failed" };

interface PaneProps {
  pane: Pane;
  today: Date;
  items: MealPlanItemWithRelations[] | undefined;
  loading: boolean;
  family: GridFamily | null;
  goal: Goal;
  /** Decides whether the premium control (Confirm) is drawn, and how. */
  plan: Plan;
  /** The pane day's meals already eaten; undefined while not known. */
  confirmedIds: Set<number> | undefined;
  /** Changes when a click elsewhere should move focus to the heading. */
  focusToken: number;
  onSelect: (next: Selection) => void;
  /** Escape in the meal pane: back to the day, focus back on the cell. */
  onBackToGrid: (day: string, meal: MealType) => void;
  /** A meal was removed for good: the address should stop naming it. */
  onRemoved: (itemId: number) => void;
  /** The person's own allergies; undefined while they are not known. */
  userAllergies: Allergy[] | undefined;
  /** Who a new meal is for until someone chooses. */
  defaultChoice: AudienceChoice;
}

/** What a failed change left to say, and beside which meal. */
interface Problem {
  itemId: number;
  text: string;
}

/** The three changes a meal can take, as the pane's parts call them. */
interface Actions {
  remove: (item: MealPlanItemWithRelations) => void;
  setAudience: (
    item: MealPlanItemWithRelations,
    choice: AudienceChoice,
  ) => void;
  confirm: (item: MealPlanItemWithRelations) => void;
  /** Opens the ways to pick another dish for this meal. */
  change: (item: MealPlanItemWithRelations) => void;
  showUpgrade: (item: MealPlanItemWithRelations) => void;
  problem: Problem | null;
  /** Something to say about a meal that is not a failure. */
  notice: Problem | null;
  /** The meal whose Confirm was pressed on the free plan. */
  upgradeFor: number | null;
}

function problemText(action: MealAction, error: unknown): string {
  return actionProblemText(
    action,
    error instanceof ApiProblem ? error.reply : { status: 500, body: null },
  );
}

const number = (value: number) => value.toLocaleString("en-US");

export default function PlannerPane(props: PaneProps) {
  const { pane } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  // "Change this meal" is open for one meal, until the pane is sent somewhere
  // else (a click in the grid changes the token).
  const [changing, setChanging] = useState<{
    itemId: number;
    token: number;
  } | null>(null);
  const changingThis =
    pane.kind === "meal" &&
    changing?.itemId === pane.item.id &&
    changing.token === props.focusToken &&
    canChangeMeal(pane.item, props.confirmedIds);
  const paneKey =
    pane.kind === "meal"
      ? `${changingThis ? "change" : "meal"}-${pane.item.id}`
      : pane.kind === "add"
        ? `add-${pane.day}-${pane.meal}`
        : `day-${pane.day}`;

  useEffect(() => {
    if (props.focusToken > 0) heading.current?.focus();
  }, [props.focusToken]);

  // Removing a meal swaps the pane under the button that was pressed (and
  // swaps it back if the server refuses). Focus follows to the new heading.
  const focusAfterSwap = useRef(false);
  useEffect(() => {
    if (!focusAfterSwap.current) return;
    focusAfterSwap.current = false;
    heading.current?.focus();
  }, [paneKey]);

  const [problem, setProblem] = useState<Problem | null>(null);
  const [upgradeFor, setUpgradeFor] = useState<number | null>(null);
  // Read out by a screen reader; sighted people see the change itself.
  const [said, setSaid] = useState("");

  const failed =
    (action: MealAction) => (input: { id: number }, error: unknown) =>
      setProblem({ itemId: input.id, text: problemText(action, error) });

  const removeItem = useRemoveItem({
    onDone: ({ id, title }) => {
      setSaid(`Removed ${title}`);
      props.onRemoved(id);
    },
    onFailed: (input, error) => {
      // The meal is back in the pane: so is the focus.
      focusAfterSwap.current = true;
      failed("remove")(input, error);
    },
  });
  const setAudience = useSetAudience({
    onDone: () => setSaid("Changed who the meal is for"),
    onFailed: failed("audience"),
  });
  const confirmItem = useConfirmItem({
    onDone: ({ title }) => setSaid(`Marked ${title} as eaten`),
    onFailed: failed("confirm"),
  });

  // Adding answers after the pane may have moved on, so it lives here, not
  // in the add pane: the new meal opens only if its slot is still showing.
  const showing = useRef(pane);
  useEffect(() => {
    showing.current = pane;
  }, [pane]);
  const [addProblem, setAddProblem] = useState<{
    slot: string;
    text: string;
  } | null>(null);
  /** "Allergens not checked" for a meal just added, where no line says so. */
  const [notice, setNotice] = useState<Problem | null>(null);
  const addItem = useAddItem({
    onDone: (input, itemId) => {
      setSaid(addedText(input.title, input.meal, input.note));
      if (itemId === null) return;
      // With family planning on, the meal's own line already says it.
      setNotice(
        input.note && !props.family ? { itemId, text: `${input.note}.` } : null,
      );
      const now = showing.current;
      if (
        now.kind === "add" &&
        now.day === input.day &&
        now.meal === input.meal
      ) {
        props.onSelect({ kind: "item", day: input.day, itemId });
      }
    },
    onFailed: (input, error) =>
      setAddProblem({
        slot: `${input.day}|${input.meal}`,
        text: problemText("add", error),
      }),
  });

  const [changeProblem, setChangeProblem] = useState<Problem | null>(null);
  const changeItem = useChangeItem({
    onDone: (input) => {
      setSaid(changedText(input.title, input.note));
      // With family planning on, the meal's own line already says it.
      setNotice(
        input.note && !props.family
          ? { itemId: input.id, text: `${input.note}.` }
          : null,
      );
      // Back to the meal, which now shows the new dish; focus follows.
      focusAfterSwap.current = true;
      setChanging((now) => (now?.itemId === input.id ? null : now));
    },
    onFailed: (input, error) => {
      const said = { itemId: input.id, text: problemText("change", error) };
      // Eaten in between (409): the day's eaten meals are read again, which
      // takes the ways of changing away. The reason goes where the person
      // will be looking: beside the meal.
      if (error instanceof ApiProblem && error.reply.status === 409) {
        focusAfterSwap.current = true;
        setChanging((now) => (now?.itemId === input.id ? null : now));
        setProblem(said);
        return;
      }
      setChangeProblem(said);
    },
  });

  const begin = () => {
    setChangeProblem(null);
    setProblem(null);
    setUpgradeFor(null);
    setAddProblem(null);
    setNotice(null);
    setSaid("");
  };

  const actions: Actions = {
    problem,
    notice,
    upgradeFor,
    showUpgrade: (item) => {
      begin();
      setUpgradeFor(item.id);
    },
    remove: (item) => {
      begin();
      focusAfterSwap.current = true;
      removeItem.mutate({ id: item.id, title: itemTitle(item) });
    },
    setAudience: (item, choice) => {
      if (setAudience.isPending) return;
      begin();
      setAudience.mutate({ id: item.id, choice });
    },
    change: (item) => {
      begin();
      focusAfterSwap.current = true;
      setChanging({ itemId: item.id, token: props.focusToken });
    },
    confirm: (item) => {
      begin();
      confirmItem.mutate({
        id: item.id,
        day: item.plannedDate,
        title: itemTitle(item),
      });
    },
  };

  // Going somewhere else in the pane leaves the last message behind.
  const onSelect = (next: Selection) => {
    begin();
    setChanging(null);
    focusAfterSwap.current = false;
    props.onSelect(next);
  };

  const closeChange = () => {
    begin();
    focusAfterSwap.current = true;
    setChanging(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || pane.kind === "day") return;
    event.preventDefault();
    // From the ways to change a meal, Escape goes back to the meal.
    if (changingThis) {
      closeChange();
      return;
    }
    props.onBackToGrid(pane.day, pane.meal);
  };

  return (
    <aside
      className="plan-pane"
      aria-labelledby="plan-pane-heading"
      onKeyDown={onKeyDown}
    >
      {/* The key restarts the short fade whenever the pane shows something else. */}
      <div className="plan-pane-body" key={paneKey}>
        {pane.kind === "add" ? (
          <PlannerAddPane
            day={pane.day}
            meal={pane.meal}
            today={props.today}
            plan={props.plan}
            family={props.family}
            userAllergies={props.userAllergies}
            defaultChoice={props.defaultChoice}
            heading={heading}
            addingKey={
              addItem.isPending &&
              addItem.variables?.day === pane.day &&
              addItem.variables.meal === pane.meal
                ? addItem.variables.key
                : null
            }
            locked={addItem.isPending}
            problem={
              addProblem?.slot === `${pane.day}|${pane.meal}`
                ? addProblem.text
                : null
            }
            onAdd={(input) => {
              if (addItem.isPending) return;
              begin();
              addItem.mutate(input);
            }}
            onBack={() => onSelect({ kind: "day", day: pane.day })}
          />
        ) : pane.kind === "meal" && changingThis ? (
          <PlannerAddPane
            day={pane.day}
            meal={pane.meal}
            today={props.today}
            plan={props.plan}
            family={props.family}
            userAllergies={props.userAllergies}
            defaultChoice={props.defaultChoice}
            heading={heading}
            change={{
              title: itemTitle(pane.item),
              choice: {
                audience: pane.item.audience,
                familyProfileId: pane.item.familyProfileId,
              },
              servings: pane.item.servings,
              recipeId: pane.item.recipeId,
            }}
            addingKey={
              changeItem.isPending && changeItem.variables?.id === pane.item.id
                ? changeItem.variables.key
                : null
            }
            locked={changeItem.isPending || addItem.isPending}
            problem={
              changeProblem?.itemId === pane.item.id ? changeProblem.text : null
            }
            onAdd={(input) => {
              if (changeItem.isPending) return;
              setChangeProblem(null);
              setSaid("");
              changeItem.mutate({
                id: pane.item.id,
                key: input.key,
                source: input.source,
                title: input.title,
                note: input.note,
              });
            }}
            onBack={closeChange}
          />
        ) : pane.kind === "meal" ? (
          <MealPane
            {...props}
            onSelect={onSelect}
            pane={pane}
            heading={heading}
            actions={actions}
          />
        ) : (
          <DayPane
            {...props}
            onSelect={onSelect}
            day={pane.day}
            heading={heading}
            actions={actions}
          />
        )}
      </div>
      <p className="sr-only" role="status">
        {said}
      </p>
    </aside>
  );
}

type HeadingRef = React.RefObject<HTMLHeadingElement | null>;

function ActionProblem({ text }: { text: string }) {
  return (
    <p className="plan-action-problem" role="alert">
      {text}
    </p>
  );
}

// --- A day ------------------------------------------------------------------

function DayPane(
  props: PaneProps & { day: string; heading: HeadingRef; actions: Actions },
) {
  const { title, detail } = dayHeading(props.day, props.today);
  const sections = daySections(props.items, props.day);
  const step = addStep(props.day, props.today, props.plan);
  return (
    <>
      <div className="plan-pane-head">
        <h2 id="plan-pane-heading" ref={props.heading} tabIndex={-1}>
          {title}
        </h2>
        <p className="plan-pane-detail">{detail}</p>
      </div>

      {props.loading ? (
        <div className="plan-pane-loading" aria-busy="true">
          <div className="plan-block plan-block-ring" />
          <div className="plan-block plan-block-row" />
          <div className="plan-block plan-block-row" />
          <div className="plan-block plan-block-row" />
        </div>
      ) : (
        <>
          <DayRing
            totals={dayTotals(props.items, props.day)}
            goal={props.goal}
          />
          {sections.map((section) => (
            <section
              key={section.meal}
              className="plan-section"
              aria-label={MEAL_LABELS[section.meal]}
            >
              <h3>
                {MEAL_LABELS[section.meal]}
                {section.items.length > 0 ? (
                  <span className="plan-section-summary">
                    · {section.summary.itemCount}{" "}
                    {section.summary.itemCount === 1 ? "item" : "items"} ·{" "}
                    {number(section.summary.totalCalories)} cal
                  </span>
                ) : null}
              </h3>
              {section.items.length === 0 ? (
                <p className="plan-section-empty">Nothing planned</p>
              ) : (
                <ul className="plan-rows">
                  {section.items.map((item) => (
                    <DayRow
                      key={item.id}
                      item={item}
                      family={props.family}
                      control={confirmControl(
                        item,
                        props.plan,
                        props.confirmedIds,
                      )}
                      problem={
                        props.actions.problem?.itemId === item.id
                          ? props.actions.problem.text
                          : null
                      }
                      onConfirm={() => props.actions.confirm(item)}
                      onOpen={() =>
                        props.onSelect({
                          kind: "item",
                          day: props.day,
                          itemId: item.id,
                        })
                      }
                    />
                  ))}
                </ul>
              )}
              {step.allowed ? (
                <button
                  type="button"
                  className="plan-add-row"
                  onClick={() =>
                    props.onSelect({
                      kind: "slot",
                      day: props.day,
                      meal: section.meal,
                    })
                  }
                >
                  <Plus size={16} />
                  Add {MEAL_LABELS[section.meal].toLowerCase()} item
                </button>
              ) : null}
            </section>
          ))}
          {!step.allowed && step.reason ? (
            <p className="plan-action-note">{step.reason}</p>
          ) : null}
        </>
      )}
    </>
  );
}

const RING_RADIUS = 52;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function DayRing(props: {
  totals: { calories: number; protein: number; carbs: number; fat: number };
  goal: Goal;
}) {
  const { totals, goal } = props;
  const goalCalories = goal.state === "known" ? goal.calories : null;
  const drawn =
    goalCalories === null ? 0 : ringFraction(totals.calories, goalCalories);
  const label =
    (goalCalories === null
      ? `${number(totals.calories)} calories planned. `
      : `${number(totals.calories)} of ${number(goalCalories)} calories planned. `) +
    `${totals.protein} grams protein, ${totals.carbs} grams carbs, ${totals.fat} grams fat`;
  return (
    <div className="plan-ring-row">
      <div className="plan-ring-wrap" role="img" aria-label={label}>
        <div className="plan-ring">
          <svg
            width="120"
            height="120"
            viewBox="0 0 128 128"
            aria-hidden="true"
          >
            <circle
              className="plan-ring-track"
              cx="64"
              cy="64"
              r={RING_RADIUS}
            />
            {drawn > 0 ? (
              <circle
                className="plan-ring-value"
                cx="64"
                cy="64"
                r={RING_RADIUS}
                strokeDasharray={`${drawn * RING_LENGTH} ${RING_LENGTH}`}
              />
            ) : null}
          </svg>
          <div className="plan-ring-text" aria-hidden="true">
            <span className="plan-ring-number">{number(totals.calories)}</span>
            {goalCalories !== null ? (
              <span className="plan-ring-goal">of {number(goalCalories)}</span>
            ) : null}
          </div>
        </div>
        <div className="plan-macros" aria-hidden="true">
          <Macro className="is-protein" grams={totals.protein} name="Protein" />
          <Macro className="is-carbs" grams={totals.carbs} name="Carbs" />
          <Macro className="is-fat" grams={totals.fat} name="Fat" />
        </div>
      </div>
      {goal.state === "failed" ? (
        <p className="plan-ring-note" role="status">
          We couldn’t load your calorie goal.
        </p>
      ) : null}
    </div>
  );
}

function Macro(props: { className: string; grams: number; name: string }) {
  return (
    <div className="plan-macro">
      <span className={`plan-macro-grams ${props.className}`}>
        {props.grams}g
      </span>
      <span className="plan-macro-name">{props.name}</span>
    </div>
  );
}

/** Who the meal is for and its allergen lines; nothing without family planning. */
function familyLines(
  item: MealPlanItemWithRelations,
  family: GridFamily | null,
) {
  if (!family) return { audienceLabel: null, clashLines: [] };
  return getItemFamilyInfo(
    item,
    { allergies: family.userAllergies },
    family.profiles,
  );
}

function ClashLines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((line) => (
        <span
          key={line}
          className={
            line === ALLERGENS_NOT_CHECKED
              ? "plan-clash is-unknown"
              : "plan-clash"
          }
        >
          {line}
        </span>
      ))}
    </>
  );
}

function macroLine(item: MealPlanItemWithRelations): string {
  const macros = computeItemMacros(item);
  return macros ? formatMacroLine(macros) : "Nutrition not known";
}

function DayRow(props: {
  item: MealPlanItemWithRelations;
  family: GridFamily | null;
  control: ReturnType<typeof confirmControl>;
  problem: string | null;
  onConfirm: () => void;
  onOpen: () => void;
}) {
  const { item } = props;
  const info = familyLines(item, props.family);
  const eaten = props.control === "eaten";
  const row = useRef<HTMLButtonElement>(null);
  return (
    <li className="plan-day-row">
      {/* The circle is drawn only where it works: on the free plan the
          upgrade note lives in the meal's own pane, not on every row. */}
      {props.control === "confirm" ? (
        <button
          type="button"
          className="plan-row-confirm"
          aria-label={`Confirm ${itemTitle(item)} as eaten`}
          onClick={() => {
            props.onConfirm();
            // This button goes away once the meal is eaten.
            row.current?.focus();
          }}
        >
          <Circle />
        </button>
      ) : null}
      <button
        ref={row}
        type="button"
        className={`plan-row${eaten ? " is-eaten" : ""}`}
        onClick={props.onOpen}
      >
        {eaten ? (
          <span className="plan-row-eaten">
            <CheckCircle />
            <span className="sr-only">Eaten. </span>
          </span>
        ) : null}
        <span className="plan-row-text">
          <span className="plan-row-top">
            <span className="plan-row-title">{itemTitle(item)}</span>
            {info.audienceLabel ? (
              <span className="plan-row-audience">{info.audienceLabel}</span>
            ) : null}
          </span>
          <ClashLines lines={info.clashLines} />
          <span className="plan-row-macros">{macroLine(item)}</span>
        </span>
      </button>
      {props.problem ? <ActionProblem text={props.problem} /> : null}
    </li>
  );
}

// --- One planned meal -------------------------------------------------------

function MealPane(
  props: PaneProps & {
    pane: Extract<Pane, { kind: "meal" }>;
    heading: HeadingRef;
    actions: Actions;
  },
) {
  const { actions } = props;
  const { item, others, day, meal } = props.pane;
  const info = familyLines(item, props.family);
  const { title: dayTitle, detail } = dayHeading(day, props.today);
  const control = confirmControl(item, props.plan, props.confirmedIds);
  const eaten = control === "eaten";
  const options = audienceOptions(item, props.family);
  const [choosing, setChoosing] = useState(false);
  const whoButton = useRef<HTMLButtonElement>(null);

  const src = imageSrc(item.recipe?.imageUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  return (
    <>
      <button
        type="button"
        className="plan-back"
        onClick={() => props.onSelect({ kind: "day", day })}
      >
        <ChevronLeft size={16} />
        {detail ? `${dayTitle}, ${detail}` : dayTitle}
      </button>

      <div className="plan-meal">
        <p className="plan-meal-where">
          {[MEAL_LABELS[meal], formatSheetDayLabel(day), info.audienceLabel]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="plan-meal-head">
          {src !== null && src !== failedSrc ? (
            <img
              src={src}
              alt=""
              width="76"
              height="76"
              onError={() => setFailedSrc(src)}
            />
          ) : null}
          <div className="plan-meal-text">
            <h2 id="plan-pane-heading" ref={props.heading} tabIndex={-1}>
              {itemTitle(item)}
            </h2>
            <span className="plan-row-macros">{macroLine(item)}</span>
            <ClashLines lines={info.clashLines} />
          </div>
        </div>
        {eaten ? (
          <p className="plan-meal-eaten">
            <CheckCircle />
            Eaten
          </p>
        ) : null}

        <div className="plan-actions">
          {control === "confirm" || control === "upgrade" ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => {
                if (control === "upgrade") {
                  actions.showUpgrade(item);
                  return;
                }
                actions.confirm(item);
                // This button gives way to "Eaten".
                props.heading.current?.focus();
              }}
            >
              Confirm as eaten
            </button>
          ) : null}
          {options.length > 0 ? (
            <button
              ref={whoButton}
              type="button"
              className="btn btn-quiet btn-small"
              aria-expanded={choosing}
              aria-controls="plan-audience"
              onClick={() => setChoosing((open) => !open)}
            >
              Who’s it for?
            </button>
          ) : null}
          {canChangeMeal(item, props.confirmedIds) ? (
            <button
              type="button"
              className="btn btn-quiet btn-small"
              onClick={() => actions.change(item)}
            >
              Change this meal
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-quiet btn-small plan-remove"
            onClick={() => actions.remove(item)}
          >
            Remove
          </button>
        </div>
        {choosing ? (
          <div
            id="plan-audience"
            className="plan-chips"
            role="group"
            aria-label="Who’s it for?"
            onKeyDown={(event) => {
              // Escape closes the chooser, not the whole meal.
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              setChoosing(false);
              whoButton.current?.focus();
            }}
          >
            {options.map((option) => (
              <button
                key={option.label + String(option.choice.familyProfileId)}
                type="button"
                className="plan-chip"
                aria-pressed={option.selected}
                onClick={() => {
                  setChoosing(false);
                  whoButton.current?.focus();
                  if (!option.selected) {
                    actions.setAudience(item, option.choice);
                  }
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        {actions.notice?.itemId === item.id ? (
          <p className="plan-action-note">{actions.notice.text}</p>
        ) : null}
        {actions.upgradeFor === item.id ? (
          <p className="plan-action-note" role="status">
            {UPGRADE_NOTE.confirm}
          </p>
        ) : null}
        {actions.problem?.itemId === item.id ? (
          <ActionProblem text={actions.problem.text} />
        ) : null}
      </div>

      {others.length > 0 ? (
        <section className="plan-also" aria-labelledby="plan-also-heading">
          <h3 id="plan-also-heading">
            Also for {MEAL_LABELS[meal].toLowerCase()}
          </h3>
          <ul className="plan-rows">
            {others.map((other) => {
              const label = familyLines(other, props.family).audienceLabel;
              return (
                <li key={other.id}>
                  <button
                    type="button"
                    className="plan-row"
                    onClick={() =>
                      props.onSelect({ kind: "item", day, itemId: other.id })
                    }
                  >
                    <span className="plan-row-text">
                      <span className="plan-row-title">{itemTitle(other)}</span>
                      <span className="plan-row-macros">
                        {label
                          ? `${macroLine(other)} · ${label}`
                          : macroLine(other)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
