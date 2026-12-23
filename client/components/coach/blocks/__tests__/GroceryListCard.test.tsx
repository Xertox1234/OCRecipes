// @vitest-environment jsdom
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import GroceryListCard from "../GroceryListCard";
import { groceryListKey } from "@/hooks/useGroceryList";
import { ApiError } from "@/lib/api-error";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));

const item = (id: number, name: string, over: object = {}) => ({
  id,
  name,
  quantity: "2.00",
  unit: "can",
  count: 1,
  category: "pantry",
  isChecked: false,
  addedToPantry: false,
  ...over,
});
const snapshot: GroceryListBlock["snapshot"] = {
  title: "Old title",
  openCount: 1,
  boughtCount: 0,
  items: [{ id: 1, name: "Beans", quantity: 2, unit: "can", count: 1 }],
};

let server: { items: object[]; error: Error | null };
beforeEach(() => {
  vi.clearAllMocks();
  server = {
    items: [
      item(1, "Beans"),
      item(2, "Cumin", { isChecked: true }),
      item(3, "Rice", { quantity: "500.00", unit: "g", count: 2 }),
      item(4, "Salt", { quantity: null, unit: null }),
      item(5, "Tortillas"),
    ],
    error: null,
  };
  api.mockImplementation(async () => {
    if (server.error) throw server.error;
    return { json: async () => ({ id: 9, title: "This week", ...server }) };
  });
});
afterEach(() => onlineManager.setOnline(true));

const show = (saved?: GroceryListBlock["snapshot"]) => {
  const { wrapper, queryClient } = createQueryWrapper();
  render(<GroceryListCard listId={9} snapshot={saved} />, { wrapper });
  return queryClient;
};

describe("GroceryListCard", () => {
  it("shows the first items still to buy and how far the shop is", async () => {
    show();
    expect(await screen.findByText("This week")).toBeTruthy();
    expect(screen.getByText("1 of 5 in the cart")).toBeTruthy();
    expect(screen.getByLabelText("Beans, 2 cans")).toBeTruthy();
    expect(screen.getByLabelText("Rice, 2 times 500 g")).toBeTruthy();
    expect(screen.getByLabelText("Salt")).toBeTruthy();
    expect(screen.queryByText("Cumin")).toBeNull();
    expect(screen.queryByText("Tortillas")).toBeNull();
    expect(screen.getByText("2 more, 1 of them in the cart")).toBeTruthy();
  });

  it("shows the reply's items, then the list as it is now", async () => {
    show(snapshot);
    expect(screen.getByText("Old title")).toBeTruthy();
    // The same words from the saved number and the live decimal string.
    expect(screen.getByLabelText("Beans, 2 cans")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    expect(await screen.findByText("This week")).toBeTruthy();
    expect(screen.getByLabelText("Beans, 2 cans")).toBeTruthy();
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  it("says when everything is in the cart, or there is nothing", async () => {
    server.items = [item(2, "Cumin", { isChecked: true })];
    const queryClient = show();
    expect(await screen.findByText("Everything is in the cart.")).toBeTruthy();
    server.items = [];
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This list is empty.")).toBeTruthy();
  });

  it("says a deleted list is gone, over what was loaded or saved", async () => {
    const queryClient = show(snapshot);
    await screen.findByText("This week");
    server.error = new ApiError("404: gone", "NOT_FOUND", 404);
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This list was deleted.")).toBeTruthy();
    expect(screen.queryByText("Beans")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the last items after a failed refresh, and says so", async () => {
    const queryClient = show();
    await screen.findByText("This week");
    server.error = new ApiError("500: down", undefined, 500);
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    expect(screen.getByText("Beans")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });

  it("says it did not load, aloud too, with nothing to show", async () => {
    server.error = new ApiError("500: down", undefined, 500);
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    show();
    expect(await screen.findByText("Your list didn't load.")).toBeTruthy();
    await waitFor(() =>
      expect(say).toHaveBeenCalledWith("Your list didn't load."),
    );
  });

  it("does not wait for ever offline", async () => {
    onlineManager.setOnline(false);
    show();
    expect(await screen.findByText("Your list didn't load.")).toBeTruthy();
  });
});
