// The Meal Plan page: four days as a grid on the left, and a pane on the right
// that shows whatever was clicked. One island, because the grid and the pane
// share the selection.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md (S1: the
// read-only planner). Nothing here changes a meal yet, so nothing that would
// (add, remove, confirm, who it's for) is drawn: every visible control goes
// somewhere.
import { QueryClientProvider } from "@tanstack/react-query";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

import { toLocalDateString } from "@shared/lib/date";
import {
  filterItemsForAudience,
  resolveAudienceFilter,
  type AudienceFilter,
} from "@shared/lib/meal-plan/family";
import {
  addDays,
  buildWeekGrid,
  countPlannedSlots,
  countTotalSlots,
  getCellAccessibilityLabel,
  getDayHeaderAccessibilityLabel,
  getDayWindow,
  GRID_MEAL_TYPES,
  parseLocalDateString,
  type GridCell,
  type GridDay,
} from "@shared/lib/meal-plan/grid";
import { MEAL_LABELS, type MealType } from "@shared/lib/meal-plan/items";
import type { FamilyProfile } from "@shared/schema";

import {
  addStep,
  defaultAddAudience,
  familyPlanningOn,
  imageSrc,
  nextStep,
  paneFor,
  planFamily,
  planTier,
  rangeLabel,
  readSelection,
  selectionAfterMidnight,
  WINDOW_DAYS,
  windowStartFor,
  writeSelection,
  type Plan,
  type Selection,
} from "../lib/planner";
import {
  createPlannerQueryClient,
  useCalorieGoal,
  useConfirmedIds,
  useDietaryProfile,
  useFamilyProfiles,
  useMealPlanItems,
  useSubscription,
} from "../lib/planner-data";
import { ChevronLeft, ChevronRight, Plus, UsersIcon } from "./planner-icons";
import PlannerPane from "./PlannerPane";

function startOfToday(): Date {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

export default function Planner() {
  const [client] = useState(createPlannerQueryClient);
  return (
    <QueryClientProvider client={client}>
      <PlannerScreen />
    </QueryClientProvider>
  );
}

/**
 * Owns "today" and the selection, and keeps the selection in the address bar
 * so reload, Back and a shared link keep it. The built HTML holds no date (it
 * is built once, for everyone): the page starts as grey blocks and fills in
 * once the browser says what day it is.
 */
function PlannerScreen() {
  const [today, setToday] = useState<Date | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);

  useEffect(() => {
    let current = startOfToday();
    setToday(current);
    setSelection(readSelection(window.location.search, current));

    const onHistory = () =>
      setSelection(readSelection(window.location.search, startOfToday()));
    // A tab left open past midnight: "today" moves when it is looked at again.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const fresh = startOfToday();
      if (fresh.getTime() === current.getTime()) return;
      const old = current;
      current = fresh;
      setToday(fresh);
      setSelection((was) =>
        was ? selectionAfterMidnight(was, old, fresh) : was,
      );
    };
    window.addEventListener("popstate", onHistory);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("popstate", onHistory);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const select = useCallback(
    (next: Selection) => {
      if (!today) return;
      setSelection(next);
      const address = `${window.location.pathname}${writeSelection(next, today)}`;
      const current = `${window.location.pathname}${window.location.search}`;
      if (address !== current) window.history.pushState(null, "", address);
    },
    [today],
  );

  // A removed meal: the address stops naming it, without a new history
  // entry (Back should not lead to a meal that is gone). Only when the
  // address still names that meal: the person may have moved on meanwhile.
  const dropItem = useCallback(
    (itemId: number) => {
      if (!today) return;
      const now = readSelection(window.location.search, today);
      if (now.kind !== "item" || now.itemId !== itemId) return;
      const next: Selection = { kind: "day", day: now.day };
      setSelection(next);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${writeSelection(next, today)}`,
      );
    },
    [today],
  );

  if (!today || !selection) return <PlannerPlaceholder />;
  return (
    <PlannerBody
      today={today}
      selection={selection}
      select={select}
      dropItem={dropItem}
    />
  );
}

/** The page before the browser has run: the layout's shape, no dates. */
function PlannerPlaceholder() {
  return (
    <div className="plan-layout" aria-busy="true">
      <div className="plan-main">
        <p className="plan-status" role="status">
          Loading your meal plan…
        </p>
        <div className="plan-block plan-block-grid" />
      </div>
      <div className="plan-pane plan-block plan-block-pane" />
    </div>
  );
}

interface BodyProps {
  today: Date;
  selection: Selection;
  select: (next: Selection) => void;
  dropItem: (itemId: number) => void;
}

function PlannerBody({ today, selection, select, dropItem }: BodyProps) {
  const selectedDate = parseLocalDateString(selection.day) ?? today;
  const windowStart = windowStartFor(selectedDate, today);
  const windowKey = windowStart.getTime();
  const dates = useMemo(
    () => getDayWindow(new Date(windowKey), WINDOW_DAYS),
    [windowKey],
  );
  const start = toLocalDateString(dates[0]);
  const end = toLocalDateString(dates[dates.length - 1]);

  const subscription = useSubscription();
  const diet = useDietaryProfile();
  const plan: Plan = subscription.data
    ? planTier(subscription.data)
    : subscription.isError
      ? "failed"
      : "loading";

  const features = subscription.data?.features;
  const profiles = useFamilyProfiles(familyPlanningOn(features, diet.data));
  // Null unless family planning is on and there is a profile; with null, no
  // family control or marker renders.
  const family = useMemo(
    () => planFamily(features, diet.data, profiles.data?.profiles),
    [features, diet.data, profiles.data?.profiles],
  );
  const [chosenFilter, setChosenFilter] = useState<AudienceFilter>({
    kind: "all",
  });
  const filter = resolveAudienceFilter(chosenFilter, family?.profiles ?? null);

  const items = useMealPlanItems(start, end, true);
  const goal = useCalorieGoal();
  const confirmed = useConfirmedIds(selection.day, true);

  const days = useMemo(
    () =>
      buildWeekGrid(
        family ? filterItemsForAudience(items.data ?? [], filter) : items.data,
        dates,
        today,
        family ?? undefined,
      ),
    [items.data, dates, today, family, filter],
  );

  // "Couldn't load" is for having nothing to show. A re-read that fails
  // after the meals are on screen (it follows every change) keeps them there,
  // so the message about the change itself stays visible.
  const loadFailed = items.isLoadingError;

  const pane = paneFor(selection, items.data, { today, plan });
  const step = nextStep(windowStart, today, plan);

  // Bumped when a click in the grid should move keyboard focus to the pane.
  const [focusPane, setFocusPane] = useState(0);
  const selectAndFocus = useCallback(
    (next: Selection) => {
      select(next);
      setFocusPane((n) => n + 1);
    },
    [select],
  );

  const stepTo = (offset: number) =>
    select({
      kind: "day",
      day: toLocalDateString(addDays(windowStart, offset)),
    });

  return (
    <div className="plan-layout">
      <div className="plan-main">
        <div className="plan-toolbar">
          <div className="plan-switcher">
            <button
              type="button"
              className="plan-arrow"
              aria-label="Earlier days"
              onClick={() => stepTo(-WINDOW_DAYS)}
            >
              <ChevronLeft />
            </button>
            <div className="plan-range" aria-live="polite">
              <span className="plan-range-dates">{rangeLabel(dates)}</span>
              <span className="plan-range-count">
                {items.data
                  ? `${countPlannedSlots(days)} of ${countTotalSlots(days)} planned`
                  : " "}
              </span>
            </div>
            <button
              type="button"
              className="plan-arrow"
              aria-label="Later days"
              aria-disabled={!step.allowed}
              aria-describedby={
                !step.allowed && step.reason ? "plan-limit" : undefined
              }
              onClick={() => {
                if (step.allowed) stepTo(WINDOW_DAYS);
              }}
            >
              <ChevronRight />
            </button>
          </div>
          {family ? (
            <AudienceChips
              profiles={family.profiles}
              filter={filter}
              onChoose={setChosenFilter}
            />
          ) : null}
        </div>
        {!step.allowed && step.reason ? (
          <p id="plan-limit" className="plan-limit">
            {step.reason}
          </p>
        ) : null}

        {loadFailed ? (
          <div className="plan-error" role="alert">
            <p>We couldn’t load your meal plan.</p>
            <button
              type="button"
              className="btn btn-quiet btn-small"
              onClick={() => void items.refetch()}
            >
              Try Again
            </button>
          </div>
        ) : (
          <PlanGrid
            days={days}
            loading={items.isPending}
            selection={selection}
            selectedItemId={pane.kind === "meal" ? pane.item.id : null}
            addingTo={pane.kind === "add" ? `${pane.day}|${pane.meal}` : null}
            canAdd={(day) => addStep(day, today, plan).allowed}
            onSlot={(day, meal) => selectAndFocus({ kind: "slot", day, meal })}
            onDay={(day) => selectAndFocus({ kind: "day", day })}
            onItem={(day, itemId) =>
              selectAndFocus({ kind: "item", day, itemId })
            }
          />
        )}
      </div>

      {/* Spec, States: when the plan fails to load, the pane stays empty. */}
      {loadFailed ? null : (
        <PlannerPane
          pane={pane}
          today={today}
          items={items.data}
          loading={items.isPending}
          family={family}
          goal={
            goal.data !== undefined
              ? { state: "known", calories: goal.data }
              : { state: goal.isError ? "failed" : "loading" }
          }
          plan={plan}
          confirmedIds={confirmed.data}
          onRemoved={dropItem}
          userAllergies={
            diet.data === undefined ? undefined : (diet.data?.allergies ?? [])
          }
          defaultChoice={defaultAddAudience(filter, family)}
          focusToken={focusPane}
          onSelect={selectAndFocus}
          onBackToGrid={(day, meal) => {
            select({ kind: "day", day });
            document
              .querySelector<HTMLElement>(`[data-cell="${day}|${meal}"]`)
              ?.focus();
          }}
        />
      )}
    </div>
  );
}

function sameFilter(a: AudienceFilter, b: AudienceFilter): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== "profile" || a.profileId === (b as typeof a).profileId;
}

function AudienceChips(props: {
  profiles: FamilyProfile[];
  filter: AudienceFilter;
  onChoose: (filter: AudienceFilter) => void;
}) {
  const choices: { label: string; filter: AudienceFilter }[] = [
    { label: "All", filter: { kind: "all" } },
    { label: "Me", filter: { kind: "me" } },
    ...props.profiles.map((profile) => ({
      label: profile.name,
      filter: { kind: "profile" as const, profileId: profile.id },
    })),
  ];
  return (
    <div className="plan-chips" role="group" aria-label="Show meals for">
      {choices.map((choice) => (
        <button
          key={
            choice.filter.kind === "profile"
              ? `p${choice.filter.profileId}`
              : choice.filter.kind
          }
          type="button"
          className="plan-chip"
          aria-pressed={sameFilter(choice.filter, props.filter)}
          onClick={() => props.onChoose(choice.filter)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

interface GridProps {
  days: GridDay[];
  loading: boolean;
  selection: Selection;
  selectedItemId: number | null;
  /** "day|meal" of the slot whose add pane is open. */
  addingTo: string | null;
  canAdd: (day: string) => boolean;
  onSlot: (day: string, meal: MealType) => void;
  onDay: (day: string) => void;
  onItem: (day: string, itemId: number) => void;
}

function PlanGrid(props: GridProps) {
  const { days, loading } = props;
  return (
    <div className="plan-grid-scroll">
      <div className="plan-grid" aria-busy={loading}>
        <div className="plan-corner" aria-hidden="true" />
        {days.map((day) => (
          <button
            key={day.dateStr}
            type="button"
            className={`plan-day${day.isToday ? " is-today" : ""}`}
            aria-pressed={props.selection.day === day.dateStr}
            aria-label={
              loading
                ? day.date.toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })
                : getDayHeaderAccessibilityLabel(day)
            }
            onClick={() => props.onDay(day.dateStr)}
          >
            <span className="plan-day-name">
              {day.date.toLocaleDateString("en-US", { weekday: "short" })}
            </span>
            <span className="plan-day-number">{day.date.getDate()}</span>
          </button>
        ))}

        {GRID_MEAL_TYPES.map((meal) => (
          <Fragment key={meal}>
            <div className="plan-row-label" aria-hidden="true">
              {MEAL_LABELS[meal]}
            </div>
            {days.map((day) => (
              <PlanCell
                key={`${day.dateStr}|${meal}`}
                day={day}
                meal={meal}
                loading={loading}
                selected={
                  day.cells[meal].items.some(
                    (item) => item.id === props.selectedItemId,
                  ) || props.addingTo === `${day.dateStr}|${meal}`
                }
                canAdd={props.canAdd(day.dateStr)}
                onItem={props.onItem}
                onSlot={props.onSlot}
              />
            ))}
          </Fragment>
        ))}

        <div className="plan-row-label plan-kcal-label" aria-hidden="true">
          kcal
        </div>
        {days.map((day) => (
          <div key={day.dateStr} className="plan-kcal" aria-hidden="true">
            {loading ? "" : day.calories.toLocaleString("en-US")}
          </div>
        ))}
      </div>
    </div>
  );
}

function PlanCell(props: {
  day: GridDay;
  meal: MealType;
  loading: boolean;
  selected: boolean;
  /** False past how far the plan reaches: the empty cell is not a control. */
  canAdd: boolean;
  onItem: (day: string, itemId: number) => void;
  onSlot: (day: string, meal: MealType) => void;
}) {
  const cell: GridCell = props.day.cells[props.meal];
  if (props.loading) {
    return <div className="plan-cell plan-block" aria-hidden="true" />;
  }
  const first = cell.items[0];
  if (!first) {
    if (!props.canAdd) {
      return <div className="plan-cell plan-cell-empty" aria-hidden="true" />;
    }
    return (
      <button
        type="button"
        className="plan-cell plan-cell-empty plan-cell-add"
        data-cell={`${props.day.dateStr}|${props.meal}`}
        aria-pressed={props.selected}
        aria-label={getCellAccessibilityLabel(props.day, props.meal)}
        onClick={() => props.onSlot(props.day.dateStr, props.meal)}
      >
        <Plus size={18} />
      </button>
    );
  }
  return (
    <button
      type="button"
      className="plan-cell plan-cell-filled"
      data-cell={`${props.day.dateStr}|${props.meal}`}
      aria-pressed={props.selected}
      aria-label={getCellAccessibilityLabel(props.day, props.meal)}
      onClick={() => props.onItem(props.day.dateStr, first.id)}
    >
      <CellFace cell={cell} />
    </button>
  );
}

/** A photo with the title on a dark strip; or, with no photo, the title alone. */
function CellFace({ cell }: { cell: GridCell }) {
  const src = imageSrc(cell.imageUrl);
  // A photo that will not load (gone, or a host this site does not allow)
  // falls back to the no-photo cell instead of a broken picture.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = src !== null && src !== failedSrc;
  const more =
    cell.extraCount > 0 ? (
      <span className="plan-cell-more">+{cell.extraCount}</span>
    ) : null;
  const badge = cell.family?.badge;
  return (
    <>
      {showPhoto ? (
        <>
          <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(src)}
          />
          <span className="plan-cell-strip">
            <span className="plan-cell-title">{cell.title}</span>
            {more}
          </span>
        </>
      ) : (
        <span className={`plan-cell-text${badge ? " has-badge" : ""}`}>
          <span className="plan-cell-title">{cell.title}</span>
          {more}
        </span>
      )}
      {badge ? (
        <span className="plan-badge" aria-hidden="true">
          {badge.kind === "shared" ? <UsersIcon /> : badge.initial}
        </span>
      ) : null}
    </>
  );
}
