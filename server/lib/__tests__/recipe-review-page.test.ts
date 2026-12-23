import { describe, it, expect } from "vitest";
import type { RecipeForReview } from "../../storage/recipe-takedown";
import {
  renderRecipeReviewMessage,
  renderRecipeReviewPage,
} from "../recipe-review-page";

const R2 = "https://img.example.test";
const recipe: RecipeForReview = {
  id: 7,
  title: "Soup",
  description: "Warm and quick",
  imageUrl: `${R2}/recipe-images/soup.webp`,
  ingredients: [{ name: "Salt", quantity: "1", unit: "tsp" }],
  instructions: ["Boil water", "Add salt"],
  isPublic: true,
  takenDownAt: null,
  sharedWhenTakenDown: null,
  reports: [
    { reason: "unsafe", count: 2 },
    { reason: "copied", count: 1 },
  ],
};
const render = (overrides: Partial<RecipeForReview> = {}) =>
  renderRecipeReviewPage({ ...recipe, ...overrides }, "to.ke.n", R2);

describe("recipe review page", () => {
  it("shows the recipe, and the reports per reason", () => {
    const html = render();
    for (const text of [
      "Soup",
      "Warm and quick",
      "1 tsp Salt",
      "Boil water",
      "Add salt",
      "Unsafe to make or eat: 2",
      "Copied without permission: 1",
      `<img src="${R2}/recipe-images/soup.webp"`,
    ]) {
      expect(html).toContain(text);
    }
  });

  it("offers only Take it down while the recipe is shared", () => {
    const html = render();
    expect(html).toContain('<form method="post" action="/recipe-review">');
    expect(html).toContain('name="token" value="to.ke.n"');
    expect(html).toContain('name="action" value="take_down"');
    expect(html).toContain("Take it down</button>");
    expect(html).not.toContain('value="put_back"');
  });

  it("offers only Put it back once it is down", () => {
    const html = render({
      isPublic: false,
      takenDownAt: new Date(),
      sharedWhenTakenDown: true,
    });
    expect(html).toContain('name="action" value="put_back"');
    expect(html).toContain("Put it back</button>");
    expect(html).not.toContain('value="take_down"');
  });

  it.each([false, null])(
    "offers to block sharing while the author keeps it private (isPublic %s)",
    (isPublic) => {
      const html = render({ isPublic });
      expect(html).toContain("Its author keeps it private");
      expect(html).toContain('name="action" value="take_down"');
      expect(html).toContain("Block sharing</button>");
      expect(html).not.toContain('value="put_back"');
    },
  );

  it("offers only to allow sharing again when it was private", () => {
    const html = render({
      isPublic: false,
      takenDownAt: new Date(),
      sharedWhenTakenDown: false,
    });
    expect(html).toContain('name="action" value="put_back"');
    expect(html).toContain("Allow sharing again</button>");
    expect(html).toContain("stays private");
    expect(html).not.toContain("Put it back");
    expect(html).not.toContain('value="take_down"');
  });

  it("escapes everything a person wrote", () => {
    const evil = `"><script>alert(1)</script>`;
    const html = render({
      title: evil,
      description: evil,
      ingredients: [{ name: evil, quantity: evil, unit: evil }],
      instructions: [evil],
    });
    expect(html).not.toContain("<script");
    expect(html).not.toContain('"><');
    expect(html.match(/&lt;script&gt;/g)).toHaveLength(6);
  });

  it.each([
    "https://evil.example.test/recipe-images/x.png",
    `${R2}.evil.test/recipe-images/x.png`,
    "javascript:alert(1)",
    `${R2}/recipe-images/x.png" onerror="alert(1)`,
  ])("shows no picture that is not ours: %s", (imageUrl) => {
    const html = render({ imageUrl });
    expect(html).not.toContain("<img");
    expect(html).toContain("a picture from another site");
  });

  // A query string still counts as ours, so this one reaches the src attribute.
  it("escapes the address of a picture that is ours", () => {
    const html = render({
      imageUrl: `${R2}/recipe-images/x.png?v=" onerror="alert(1)`,
    });
    expect(html).toContain("<img");
    expect(html).toContain("&quot; onerror=");
    expect(html).not.toContain('" onerror="');
  });

  // Old rows hold whatever was saved; one bad field must not block a takedown.
  it("still renders with missing or odd saved fields", () => {
    const html = render({
      description: null,
      imageUrl: null,
      ingredients: [
        { name: "Pepper" },
        { name: "Eggs", quantity: 2, unit: null },
      ] as unknown as RecipeForReview["ingredients"],
      instructions: null as unknown as string[],
      reports: [],
    });
    expect(html).toContain("Pepper");
    expect(html).toContain("2 Eggs");
    expect(html).toContain("Take it down</button>");
  });

  it("has plain pages for a bad link, a deleted recipe and an error", () => {
    expect(renderRecipeReviewMessage("invalid")).toContain(
      "This link no longer works",
    );
    expect(renderRecipeReviewMessage("deleted")).toContain("has been deleted");
    expect(renderRecipeReviewMessage("error")).toContain(
      "Something went wrong",
    );
    for (const state of ["invalid", "deleted", "error"] as const) {
      expect(renderRecipeReviewMessage(state)).not.toContain("<form");
    }
  });
});
