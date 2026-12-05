// Run with `npm test` (web/) or `npx vitest run src/lib/planner-data.test.ts`.
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import { withoutItem } from "./planner";
import { changePlans, checkPick, putBack } from "./planner-data";
import { call } from "./session";

// Only the request itself is replaced; what counts as signed out stays real.
vi.mock("./session", async (original) => ({
  ...(await original<typeof import("./session")>()),
  call: vi.fn(),
}));
const callMock = vi.mocked(call);

const meal = (id: number) =>
  ({
    id,
    plannedDate: "2026-12-02",
    mealType: "dinner",
  }) as unknown as MealPlanItemWithRelations;

const THIS_WEEK = ["/api/meal-plan", "2026-12-02", "2026-12-05"];
const NEXT_WEEK = ["/api/meal-plan", "2026-12-06", "2026-12-09"];
const OTHER = ["/api/goals"];

function filled(): QueryClient {
  const client = new QueryClient();
  client.setQueryData(THIS_WEEK, [meal(1), meal(2)]);
  client.setQueryData(NEXT_WEEK, [meal(3)]);
  client.setQueryData(OTHER, { dailyCalorieGoal: 1800 });
  return client;
}

const ids = (client: QueryClient, key: string[]) =>
  (client.getQueryData(key) as MealPlanItemWithRelations[]).map((m) => m.id);

describe("an optimistic change to the plan", () => {
  it("shows in every cached run of days, and nowhere else", async () => {
    const client = filled();
    await changePlans(client, (items) => withoutItem(items, 2));
    expect(ids(client, THIS_WEEK)).toEqual([1]);
    expect(ids(client, NEXT_WEEK)).toEqual([3]);
    expect(client.getQueryData(OTHER)).toEqual({ dailyCalorieGoal: 1800 });
  });

  it("is undone in full when the server refuses it", async () => {
    const client = filled();
    const before = await changePlans(client, () => []);
    expect(ids(client, THIS_WEEK)).toEqual([]);
    expect(ids(client, NEXT_WEEK)).toEqual([]);
    putBack(client, before);
    expect(ids(client, THIS_WEEK)).toEqual([1, 2]);
    expect(ids(client, NEXT_WEEK)).toEqual([3]);
  });

  it("leaves a cache entry that is not a list of meals alone", async () => {
    const client = filled();
    client.setQueryData(["/api/meal-plan", "odd"], { items: [] });
    await changePlans(client, () => []);
    expect(client.getQueryData(["/api/meal-plan", "odd"])).toEqual({
      items: [],
    });
  });
});

describe("the allergy check before a recipe is added", () => {
  const ivy = {
    id: 7,
    name: "Ivy",
    allergies: [{ name: "peanuts", severity: "severe" }],
  };
  type People = NonNullable<Parameters<typeof checkPick>[2]>;
  const people = (audience: "shared" | "self"): People =>
    ({
      choice: { audience, familyProfileId: null },
      family: { profiles: [ivy], userAllergies: [] },
    }) as unknown as People;
  const recipe = (allergens: unknown, ingredients: unknown[]) => ({
    status: 200,
    body: { id: 5, allergens, ingredients },
  });
  const peanuts = [{ id: "peanuts", viaDerived: false }];

  beforeEach(() => callMock.mockReset());

  it("is not checked while the person's allergies are unknown", async () => {
    expect(await checkPick(new QueryClient(), 5, null)).toEqual({
      kind: "unchecked",
    });
    expect(callMock).not.toHaveBeenCalled();
  });

  it("asks nothing and reads nothing when nobody eating has an allergy", async () => {
    expect(await checkPick(new QueryClient(), 5, people("self"))).toBeNull();
    expect(callMock).not.toHaveBeenCalled();
  });

  it("names the clash for a recipe that holds the allergen", async () => {
    callMock.mockResolvedValue(recipe(peanuts, [{}]));
    expect(await checkPick(new QueryClient(), 5, people("shared"))).toEqual({
      kind: "clash",
      lines: ["Contains peanuts \u2014 Ivy"],
    });
    expect(callMock).toHaveBeenCalledWith(
      "GET",
      "/api/meal-plan/recipes/5",
      undefined,
      undefined,
    );
  });

  it("says nothing for a checked recipe without the allergen", async () => {
    callMock.mockResolvedValue(recipe([], [{}]));
    expect(await checkPick(new QueryClient(), 5, people("shared"))).toBeNull();
  });

  it("is not checked, never safe, when the recipe has no ingredients", async () => {
    callMock.mockResolvedValue(recipe([], []));
    expect(await checkPick(new QueryClient(), 5, people("shared"))).toEqual({
      kind: "unchecked",
    });
  });

  it("is not checked, never safe, when the recipe cannot be read", async () => {
    callMock.mockResolvedValue({ status: 500, body: null });
    expect(await checkPick(new QueryClient(), 5, people("shared"))).toEqual({
      kind: "unchecked",
    });
    callMock.mockResolvedValue({ status: 200, body: { id: 5 } });
    expect(await checkPick(new QueryClient(), 6, people("shared"))).toEqual({
      kind: "unchecked",
    });
  });
});
