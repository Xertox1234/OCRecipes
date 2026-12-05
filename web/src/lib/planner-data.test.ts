// Run with `npm test` (web/) or `npx vitest run src/lib/planner-data.test.ts`.
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import { withoutItem } from "./planner";
import { changePlans, putBack } from "./planner-data";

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
