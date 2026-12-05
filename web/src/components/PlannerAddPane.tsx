// The planner's add pane (slice S3): "Add to Dinner · Wed, Dec 2", who the
// meal is for, and the person's saved recipes to pick from. The phone's add
// menu also has Simple Entry, Import and Suggest; those rows arrive with
// their own slices, so for now the recipes are shown straight away.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
import { useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ALLERGENS_NOT_CHECKED } from "@shared/lib/meal-plan/family";
import {
  formatSheetDayLabel,
  type GridFamily,
} from "@shared/lib/meal-plan/grid";
import { MEAL_LABELS, type MealType } from "@shared/lib/meal-plan/items";
import type { Allergy, MealPlanRecipe } from "@shared/schema";

import {
  addStep,
  audienceOptions,
  dayHeading,
  imageSrc,
  matchingRecipes,
  pickPeople,
  recipeCountNote,
  recipeLine,
  type AudienceChoice,
  type Plan,
} from "../lib/planner";
import { checkPick, useSavedRecipes, type AddInput } from "../lib/planner-data";
import { ChevronLeft } from "./planner-icons";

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
  /** The recipe on its way into this slot. */
  addingId: number | null;
  /** An add is on its way, here or in another slot: nothing may be picked. */
  locked: boolean;
  /** Why the last add to this slot did not happen. */
  problem: string | null;
  onAdd: (input: AddInput) => void;
  onBack: () => void;
}

/** A recipe that clashes with an allergy, waiting for "Add anyway". */
interface Clash {
  recipe: MealPlanRecipe;
  lines: string[];
}

export default function PlannerAddPane(props: AddPaneProps) {
  const { day, meal } = props;
  const client = useQueryClient();
  const recipes = useSavedRecipes();
  const { title: dayTitle, detail } = dayHeading(day, props.today);

  const [chosen, setChosen] = useState<AudienceChoice | null>(null);
  const choice = chosen ?? props.defaultChoice;
  const options = audienceOptions(choice, props.family);

  const [query, setQuery] = useState("");
  const [checking, setChecking] = useState<number | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const adding = props.addingId !== null;
  const busy = checking !== null || props.locked;

  // The check is a request: its answer must not land in a pane that has
  // since been closed or swapped for another slot.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const clashHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (clash) clashHeading.current?.focus();
  }, [clash]);

  const add = (recipe: MealPlanRecipe, note: string | null) =>
    props.onAdd({
      recipeId: recipe.id,
      title: recipe.title,
      day,
      meal,
      choice,
      note,
    });

  const pick = async (recipe: MealPlanRecipe) => {
    if (busy) return;
    setRefused(null);
    // Asked again here: the page may have been open since before midnight.
    const step = addStep(day, new Date(), props.plan);
    if (!step.allowed) {
      setRefused(step.reason ?? "This day is too far ahead to plan yet.");
      return;
    }
    setChecking(recipe.id);
    const warning = await checkPick(
      client,
      recipe.id,
      pickPeople(choice, props.family, props.userAllergies),
    );
    if (!open.current) return;
    setChecking(null);
    if (warning?.kind === "clash") {
      setClash({ recipe, lines: warning.lines });
      return;
    }
    add(recipe, warning ? ALLERGENS_NOT_CHECKED : null);
  };

  const problem = refused ?? props.problem;

  return (
    <>
      <button type="button" className="plan-back" onClick={props.onBack}>
        <ChevronLeft size={16} />
        {detail ? `${dayTitle}, ${detail}` : dayTitle}
      </button>

      <div className="plan-add">
        <h2 id="plan-pane-heading" ref={props.heading} tabIndex={-1}>
          Add to {MEAL_LABELS[meal]} · {formatSheetDayLabel(day)}
        </h2>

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

        {/* Above the list: under fifty recipes it would be out of sight. */}
        {problem ? (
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
            <p className="plan-allergy-recipe">{clash.recipe.title}</p>
            <ul className="plan-allergy-lines">
              {clash.lines.map((line) => (
                <li key={line} className="plan-clash">
                  {line}
                </li>
              ))}
            </ul>
            <p>Add it to the plan anyway?</p>
            <div className="plan-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                aria-disabled={adding}
                onClick={() => {
                  if (!adding) add(clash.recipe, null);
                }}
              >
                {adding ? "Adding…" : "Add anyway"}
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
        ) : (
          <RecipePicker
            recipes={recipes.data}
            failed={recipes.isLoadingError}
            onRetry={() => void recipes.refetch()}
            query={query}
            onQuery={setQuery}
            busyId={checking ?? props.addingId}
            locked={busy}
            onPick={(recipe) => void pick(recipe)}
          />
        )}
      </div>
    </>
  );
}

function RecipePicker(props: {
  recipes: { items: MealPlanRecipe[]; total: number } | undefined;
  failed: boolean;
  onRetry: () => void;
  query: string;
  onQuery: (next: string) => void;
  /** The recipe being checked or added. */
  busyId: number | null;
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
  if (recipes.items.length === 0) {
    return (
      <p className="plan-add-empty">
        You have no saved recipes yet. Save or create one in the OCRecipes phone
        app, then pick it here.
      </p>
    );
  }

  const shown = matchingRecipes(recipes.items, props.query);
  const note = recipeCountNote(recipes.items.length, recipes.total);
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
              busy={props.busyId === recipe.id}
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
            {props.busy ? "Adding…" : line}
          </span>
        </span>
      </button>
    </li>
  );
}
