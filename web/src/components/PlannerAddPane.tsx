// The planner's add pane: "Add to Dinner · Wed, Dec 2", who the meal is for,
// then the ways to add one. Slice S3 drew the person's saved recipes; slice
// S4 puts Simple Entry and Suggest a meal above them (PlannerAddFlows.tsx).
// The phone's menu also has Import Recipe, which the web does not draw yet.
// Slice S5 reuses the pane to change a planned meal (`change`): the same ways
// of picking a dish, without "Who's it for?" (the meal keeps who it is for).
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
import { useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ALLERGENS_NOT_CHECKED } from "@shared/lib/meal-plan/family";
import {
  formatSheetDayLabel,
  type GridFamily,
} from "@shared/lib/meal-plan/grid";
import {
  MEAL_LABELS,
  suggestionToPlanItem,
  type MealType,
} from "@shared/lib/meal-plan/items";
import type { PickWarning } from "@shared/lib/meal-plan/pick-allergens";
import type { Allergy, MealPlanRecipe } from "@shared/schema";

import {
  ADD_WORDS,
  AI_UPGRADE_NOTE,
  CHANGE_WORDS,
  addMenu,
  addStep,
  audienceOptions,
  dayHeading,
  entryRecipe,
  imageSrc,
  keptServingsNote,
  matchingRecipes,
  pickPeople,
  recipeCountNote,
  recipeLine,
  withoutRecipe,
  type AudienceChoice,
  type Plan,
} from "../lib/planner";
import {
  checkPick,
  checkUnsaved,
  useSavedRecipes,
  useSuggestions,
  type AddInput,
  type AddSource,
} from "../lib/planner-data";
import { SimpleEntryFlow, SuggestFlow } from "./PlannerAddFlows";
import { ChevronLeft, ChevronRight } from "./planner-icons";

export interface AddPaneProps {
  day: string;
  meal: MealType;
  today: Date;
  plan: Plan;
  family: GridFamily | null;
  /** The person's own allergies; undefined while they are not known. */
  userAllergies: Allergy[] | undefined;
  /** Who a new meal is for until someone chooses (the phone's default). */
  defaultChoice: AudienceChoice;
  heading: RefObject<HTMLHeadingElement | null>;
  /** What is on its way into this slot (an `AddInput` key). */
  addingKey: string | null;
  /** An add is on its way, here or in another slot: nothing may be picked. */
  locked: boolean;
  /** Why the last add to this slot did not happen. */
  problem: string | null;
  onAdd: (input: AddInput) => void;
  onBack: () => void;
  /**
   * Set when the pane changes a planned meal instead of adding one. The meal
   * keeps its day, servings and who it is for, so none of those is asked and
   * the allergy check runs against the people it is already for.
   */
  change?: {
    title: string;
    choice: AudienceChoice;
    servings: string | null;
    /** The recipe the meal is now: not offered as its own replacement. */
    recipeId: number | null;
  };
}

/** A meal about to be added: a saved recipe, an entry or a suggestion. */
interface Candidate {
  key: string;
  title: string;
  source: AddSource;
  servings?: number;
}

/** A meal that clashes with an allergy, waiting for "Add anyway". */
interface Clash {
  candidate: Candidate;
  lines: string[];
}

const recipeKey = (id: number) => `recipe-${id}`;
const suggestionKey = (index: number) => `suggestion-${index}`;
const ENTRY_KEY = "entry";

/** `value`, once it has stopped changing for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export default function PlannerAddPane(props: AddPaneProps) {
  const { day, meal } = props;
  const client = useQueryClient();
  const { title: dayTitle, detail } = dayHeading(day, props.today);

  const [chosen, setChosen] = useState<AudienceChoice | null>(null);
  const { change } = props;
  const choice = change ? change.choice : (chosen ?? props.defaultChoice);
  const options = change ? [] : audienceOptions(choice, props.family);
  const words = change ? CHANGE_WORDS : ADD_WORDS;
  const backLabel = change ? "Other ways to change" : "Other ways to add";
  const servingsNote = change ? keptServingsNote(change.servings) : null;

  const [query, setQuery] = useState("");
  // The server searches after a pause in typing, not on every key.
  const searchWord = useDebounced(query, 300);
  const recipes = useSavedRecipes(searchWord);
  const [checking, setChecking] = useState<number | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const adding = props.addingKey !== null;
  const busy = checking !== null || props.locked;

  // Which way of adding is open. Simple Entry and Suggest ask an AI model:
  // both are Premium, and Suggest is sent by the click on its row, never by
  // the view appearing (each new one is one of the day's ten).
  const [mode, setMode] = useState<"menu" | "entry" | "suggest">("menu");
  const [upgrade, setUpgrade] = useState(false);
  const menu = addMenu(props.plan);
  const suggest = useSuggestions();
  const askSuggestions = () => suggest.mutate({ day, meal });
  const toMenu = () => {
    setMode("menu");
    props.heading.current?.focus();
  };
  const open = (next: "entry" | "suggest") => {
    if (busy) return;
    setRefused(null);
    if (menu !== "open") {
      setUpgrade(true);
      return;
    }
    setMode(next);
    if (next === "suggest" && !suggest.isPending && !suggest.data) {
      askSuggestions();
    }
  };

  // The check is a request: its answer must not land in a pane that has
  // since been closed or swapped for another slot.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clashHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (clash) clashHeading.current?.focus();
  }, [clash]);

  const add = (candidate: Candidate, note: string | null) =>
    props.onAdd({ ...candidate, day, meal, choice, note });

  /** Asked at each add: the page may have been open since before midnight. */
  const dayAllowed = (): boolean => {
    setRefused(null);
    // A meal that changes is already planned on its day.
    if (change) return true;
    const step = addStep(day, new Date(), props.plan);
    if (step.allowed) return true;
    setRefused(step.reason ?? "This day is too far ahead to plan yet.");
    return false;
  };

  /** A clash asks first; a meal that could not be checked says so afterwards. */
  const offer = (candidate: Candidate, warning: PickWarning) => {
    if (warning?.kind === "clash") {
      setClash({ candidate, lines: warning.lines });
      return;
    }
    add(candidate, warning ? ALLERGENS_NOT_CHECKED : null);
  };

  const people = () => pickPeople(choice, props.family, props.userAllergies);

  /** A suggestion or an entry: nothing saved to read, so the check is at hand. */
  const pickUnsaved = (candidate: Candidate, ingredients: string[] | null) => {
    if (busy || !dayAllowed()) return;
    offer(candidate, checkUnsaved(ingredients, people()));
  };

  const pick = async (recipe: MealPlanRecipe) => {
    if (busy || !dayAllowed()) return;
    setChecking(recipe.id);
    const warning = await checkPick(client, recipe.id, people());
    if (!mounted.current) return;
    setChecking(null);
    offer(
      {
        key: recipeKey(recipe.id),
        title: recipe.title,
        source: { recipeId: recipe.id },
      },
      warning,
    );
  };

  const problem = refused ?? props.problem;

  return (
    <>
      <button type="button" className="plan-back" onClick={props.onBack}>
        <ChevronLeft size={16} />
        {change ? change.title : detail ? `${dayTitle}, ${detail}` : dayTitle}
      </button>

      <div className="plan-add">
        <h2 id="plan-pane-heading" ref={props.heading} tabIndex={-1}>
          {change ? "Change" : "Add to"} {MEAL_LABELS[meal]} ·{" "}
          {formatSheetDayLabel(day)}
        </h2>
        {change ? (
          <p className="plan-add-note">
            Now: {change.title}. Pick what to have instead.
            {servingsNote ? ` ${servingsNote}` : ""}
          </p>
        ) : null}

        {options.length > 0 ? (
          <div className="plan-add-who">
            <p id="plan-add-who" className="plan-add-label">
              Who’s it for?
            </p>
            <div
              className="plan-chips"
              role="group"
              aria-labelledby="plan-add-who"
            >
              {options.map((option) => (
                <button
                  key={option.label + String(option.choice.familyProfileId)}
                  type="button"
                  className="plan-chip"
                  aria-pressed={option.selected}
                  aria-disabled={busy || clash !== null}
                  onClick={() => {
                    // Mid-check or mid-question, the answer is for this one.
                    if (busy || clash) return;
                    setChosen(option.choice);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Above the list: under fifty recipes it would be out of sight.
            Simple Entry shows it beside its own Add button instead. */}
        {problem && mode !== "entry" ? (
          <p className="plan-action-problem" role="alert">
            {problem}
          </p>
        ) : null}
        {clash ? (
          <div
            className="plan-allergy"
            role="group"
            aria-labelledby="plan-allergy-heading"
            onKeyDown={(event) => {
              // Escape answers the question with "no"; the pane stays.
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              setClash(null);
              props.heading.current?.focus();
            }}
          >
            <h3 id="plan-allergy-heading" ref={clashHeading} tabIndex={-1}>
              Allergy check
            </h3>
            <p className="plan-allergy-recipe">{clash.candidate.title}</p>
            <ul className="plan-allergy-lines">
              {clash.lines.map((line) => (
                <li key={line} className="plan-clash">
                  {line}
                </li>
              ))}
            </ul>
            <p>{words.ask}</p>
            <div className="plan-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                aria-disabled={adding}
                onClick={() => {
                  if (!adding) add(clash.candidate, null);
                }}
              >
                {adding ? words.busy : words.anyway}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-small"
                onClick={() => {
                  setClash(null);
                  props.heading.current?.focus();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : mode === "entry" ? (
          <SimpleEntryFlow
            meal={meal}
            adding={props.addingKey === ENTRY_KEY}
            locked={busy}
            addProblem={problem}
            words={words}
            backLabel={backLabel}
            keptServings={change ? { note: servingsNote } : undefined}
            onBack={toMenu}
            onAdd={(title, totals, servings) =>
              // An entry keeps no ingredients: it cannot be checked.
              pickUnsaved(
                {
                  key: ENTRY_KEY,
                  title: title.trim(),
                  source: { recipe: entryRecipe(title, totals) },
                  servings,
                },
                null,
              )
            }
          />
        ) : mode === "suggest" ? (
          <SuggestFlow
            meal={meal}
            pending={suggest.isPending}
            error={suggest.error}
            data={suggest.data}
            addingIndex={
              suggest.data?.suggestions.findIndex(
                (_, index) => props.addingKey === suggestionKey(index),
              ) ?? null
            }
            locked={busy}
            words={words}
            backLabel={backLabel}
            onRetry={() => {
              if (!suggest.isPending) askSuggestions();
            }}
            onBack={toMenu}
            onPick={(suggestion, index) =>
              pickUnsaved(
                {
                  key: suggestionKey(index),
                  title: suggestion.title,
                  source: {
                    recipe: suggestionToPlanItem(suggestion, day, meal).recipe,
                  },
                },
                suggestion.ingredients.map((ing) => ing.name),
              )
            }
          />
        ) : (
          <>
            {menu !== "hidden" ? (
              <div className="plan-add-ways">
                <ul className="plan-rows">
                  <WayRow
                    title="Simple Entry"
                    about="Type a dish and get an estimate"
                    locked={busy}
                    onOpen={() => open("entry")}
                  />
                  <WayRow
                    title="Suggest a meal"
                    about="Three ideas that fit this day"
                    locked={busy}
                    onOpen={() => open("suggest")}
                  />
                </ul>
                {upgrade ? (
                  <p className="plan-action-note" role="status">
                    {AI_UPGRADE_NOTE}
                  </p>
                ) : null}
              </div>
            ) : null}
            <RecipePicker
              recipes={
                recipes.data && change?.recipeId != null
                  ? withoutRecipe(recipes.data, change.recipeId)
                  : recipes.data
              }
              busyWord={words.busy}
              failed={recipes.isLoadingError}
              onRetry={() => void recipes.refetch()}
              query={query}
              searchWord={searchWord}
              onQuery={setQuery}
              busyKey={
                checking !== null ? recipeKey(checking) : props.addingKey
              }
              locked={busy}
              onPick={(recipe) => void pick(recipe)}
            />
          </>
        )}
      </div>
    </>
  );
}

/** One way of adding a meal: a row of the add menu. */
function WayRow(props: {
  title: string;
  about: string;
  locked: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="plan-row plan-way"
        aria-disabled={props.locked}
        onClick={props.onOpen}
      >
        <span className="plan-row-text">
          <span className="plan-row-title">{props.title}</span>
          <span className="plan-row-macros">{props.about}</span>
        </span>
        <ChevronRight />
      </button>
    </li>
  );
}

function RecipePicker(props: {
  recipes: { items: MealPlanRecipe[]; total: number } | undefined;
  failed: boolean;
  onRetry: () => void;
  query: string;
  /** The debounced word the list on screen was searched with. */
  searchWord: string;
  onQuery: (next: string) => void;
  /** What is being checked or added (an `AddInput` key). */
  busyKey: string | null;
  busyWord: string;
  locked: boolean;
  onPick: (recipe: MealPlanRecipe) => void;
}) {
  const { recipes } = props;
  if (props.failed) {
    return (
      <div className="plan-error" role="alert">
        <p>We couldn’t load your recipes.</p>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={props.onRetry}
        >
          Try Again
        </button>
      </div>
    );
  }
  if (!recipes) {
    return (
      <div className="plan-pane-loading" aria-busy="true">
        <div className="plan-block plan-block-row" />
        <div className="plan-block plan-block-row" />
        <div className="plan-block plan-block-row" />
      </div>
    );
  }
  if (
    recipes.items.length === 0 &&
    props.query.trim() === "" &&
    props.searchWord.trim() === ""
  ) {
    return (
      <p className="plan-add-empty">
        You have no saved recipes yet. Save or create one in the OCRecipes phone
        app, then pick it here.
      </p>
    );
  }

  const shown = matchingRecipes(recipes.items, props.query);
  const note = recipeCountNote(
    recipes.items.length,
    recipes.total,
    props.searchWord.trim() !== "",
  );
  const searching = props.query.trim() !== "";
  return (
    <section className="plan-add-recipes" aria-labelledby="plan-add-recipes">
      <h3 id="plan-add-recipes">Choose a recipe</h3>
      <label className="plan-search">
        <span className="sr-only">Search your recipes</span>
        <input
          type="search"
          value={props.query}
          placeholder="Search your recipes"
          autoComplete="off"
          onChange={(event) => props.onQuery(event.target.value)}
          onKeyDown={(event) => {
            // Escape empties the box first; only from an empty box does it
            // leave the pane.
            if (event.key !== "Escape" || props.query === "") return;
            event.preventDefault();
            event.stopPropagation();
            props.onQuery("");
          }}
        />
      </label>
      <p className="sr-only" role="status">
        {searching
          ? `${shown.length} ${shown.length === 1 ? "recipe" : "recipes"} found`
          : ""}
      </p>
      {shown.length === 0 ? (
        <p className="plan-add-empty">
          No recipes match “{props.query.trim()}”.
        </p>
      ) : (
        <ul className="plan-rows">
          {shown.map((recipe) => (
            <RecipeRow
              key={recipe.id}
              recipe={recipe}
              busy={props.busyKey === recipeKey(recipe.id)}
              busyWord={props.busyWord}
              locked={props.locked}
              onPick={() => props.onPick(recipe)}
            />
          ))}
        </ul>
      )}
      {note ? <p className="plan-add-note">{note}</p> : null}
    </section>
  );
}

function RecipeRow(props: {
  recipe: MealPlanRecipe;
  busy: boolean;
  busyWord: string;
  locked: boolean;
  onPick: () => void;
}) {
  const { recipe } = props;
  const src = imageSrc(recipe.imageUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const line = recipeLine(recipe);
  return (
    <li>
      <button
        type="button"
        className="plan-row plan-recipe"
        aria-disabled={props.locked}
        onClick={props.onPick}
      >
        {src !== null && src !== failedSrc ? (
          <img
            src={src}
            alt=""
            width="44"
            height="44"
            loading="lazy"
            onError={() => setFailedSrc(src)}
          />
        ) : (
          <span className="plan-recipe-blank" aria-hidden="true" />
        )}
        <span className="plan-row-text">
          <span className="plan-row-title">{recipe.title}</span>
          <span className="plan-row-macros">
            {props.busy ? props.busyWord : line}
          </span>
        </span>
      </button>
    </li>
  );
}
