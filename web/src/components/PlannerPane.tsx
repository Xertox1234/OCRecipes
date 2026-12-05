// The planner's right-hand pane: the day that was clicked, or one planned
// meal. Read-only in slice S1: the actions (confirm, who it's for, remove,
// change, add) arrive with the slices that make them work.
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
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import {
  dayHeading,
  daySections,
  dayTotals,
  imageSrc,
  ringFraction,
  type Pane,
  type Selection,
} from "../lib/planner";
import { CheckCircle, ChevronLeft } from "./planner-icons";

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
  /** The pane day's meals already eaten; undefined while not known. */
  confirmedIds: Set<number> | undefined;
  /** Changes when a click elsewhere should move focus to the heading. */
  focusToken: number;
  onSelect: (next: Selection) => void;
  /** Escape in the meal pane: back to the day, focus back on the cell. */
  onBackToGrid: (day: string, meal: MealType) => void;
}

const number = (value: number) => value.toLocaleString("en-US");

export default function PlannerPane(props: PaneProps) {
  const { pane } = props;
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (props.focusToken > 0) heading.current?.focus();
  }, [props.focusToken]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || pane.kind !== "meal") return;
    event.preventDefault();
    props.onBackToGrid(pane.day, pane.item.mealType as MealType);
  };

  return (
    <aside
      className="plan-pane"
      aria-labelledby="plan-pane-heading"
      onKeyDown={onKeyDown}
    >
      {/* The key restarts the short fade whenever the pane shows something else. */}
      <div
        className="plan-pane-body"
        key={pane.kind === "meal" ? `meal-${pane.item.id}` : `day-${pane.day}`}
      >
        {pane.kind === "meal" ? (
          <MealPane {...props} pane={pane} heading={heading} />
        ) : (
          <DayPane {...props} day={pane.day} heading={heading} />
        )}
      </div>
    </aside>
  );
}

type HeadingRef = React.RefObject<HTMLHeadingElement | null>;

// --- A day ------------------------------------------------------------------

function DayPane(props: PaneProps & { day: string; heading: HeadingRef }) {
  const { title, detail } = dayHeading(props.day, props.today);
  const sections = daySections(props.items, props.day);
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
                      eaten={props.confirmedIds?.has(item.id) === true}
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
            </section>
          ))}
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
  eaten: boolean;
  onOpen: () => void;
}) {
  const { item } = props;
  const info = familyLines(item, props.family);
  return (
    <li>
      <button
        type="button"
        className={`plan-row${props.eaten ? " is-eaten" : ""}`}
        onClick={props.onOpen}
      >
        {props.eaten ? (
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
    </li>
  );
}

// --- One planned meal -------------------------------------------------------

function MealPane(
  props: PaneProps & {
    pane: Extract<Pane, { kind: "meal" }>;
    heading: HeadingRef;
  },
) {
  const { item, others, day } = props.pane;
  const meal = item.mealType as MealType;
  const info = familyLines(item, props.family);
  const { title: dayTitle, detail } = dayHeading(day, props.today);
  const eaten = props.confirmedIds?.has(item.id) === true;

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
