import { describe, it, expect } from "vitest";
import {
  describeRemoval,
  describeRestore,
  groceryMenuOptions,
} from "../grocery-remove-utils";

const item = (name: string, isChecked = false) => ({ name, isChecked });

describe("describeRemoval", () => {
  it("names a single swiped item", () => {
    expect(describeRemoval([item("Milk")], "remove")).toEqual({
      message: "Removed Milk",
      announcement: "Milk removed. Undo is available.",
    });
  });

  it("counts cleared ticked items", () => {
    expect(
      describeRemoval([item("Eggs", true), item("Bread", true)], "checked"),
    ).toEqual({
      message: "Cleared 2 ticked items",
      announcement: "2 ticked items cleared. Undo is available.",
    });
    expect(describeRemoval([item("Eggs", true)], "checked").message).toBe(
      "Cleared 1 ticked item",
    );
  });

  it("says when clear all emptied the list", () => {
    expect(describeRemoval([item("Milk"), item("Eggs")], "all")).toEqual({
      message: "Cleared all items",
      announcement: "All items cleared. The list is empty.",
    });
  });
});

describe("describeRestore", () => {
  it("names one item that is back", () => {
    expect(describeRestore([item("Milk")], 0)).toEqual({
      announcement: "Milk is back on your list.",
      skippedMessage: null,
    });
  });

  it("counts several and reports any a full list left out", () => {
    expect(describeRestore([item("Milk"), item("Eggs")], 1)).toEqual({
      announcement: "2 items are back on your list.",
      skippedMessage: "List full: 1 item wasn't added",
    });
  });

  it("says nothing came back when every row was left out", () => {
    expect(describeRestore([], 2)).toEqual({
      announcement: null,
      skippedMessage: "List full: 2 items weren't added",
    });
  });
});

describe("groceryMenuOptions", () => {
  it("offers clear ticked only when something is ticked", () => {
    expect(groceryMenuOptions([item("Milk")])).toEqual({
      canClearChecked: false,
      canClearAll: true,
    });
    expect(groceryMenuOptions([item("Milk"), item("Eggs", true)])).toEqual({
      canClearChecked: true,
      canClearAll: true,
    });
  });

  it("offers neither on an empty list", () => {
    expect(groceryMenuOptions([])).toEqual({
      canClearChecked: false,
      canClearAll: false,
    });
  });
});
