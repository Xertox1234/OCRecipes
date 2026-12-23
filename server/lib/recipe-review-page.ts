/**
 * The page behind the "Review this recipe" link in a report email
 * (server/routes/recipe-review.ts). Server-rendered like verify-email-page.ts,
 * so it works in any phone's browser with no app and no sign-in.
 *
 * SECURITY: a recipe is text a stranger wrote, shown on a page that can act.
 * Every value from it goes through `text()`, the page has no scripts, and a
 * picture is shown only when it is stored by us.
 */
import { RECIPE_REPORT_REASONS } from "@shared/constants/recipe-report";
import type { RecipeForReview } from "../storage/recipe-takedown";
import { escapeHtml } from "./html-escape";
import { classifyRecipeImageUrl } from "./recipe-image-keys";

/** Escaped. Old rows can hold null or a number where the type says string. */
const text = (value: unknown): string =>
  value === null || value === undefined ? "" : escapeHtml(String(value));

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function picture(url: string | null, r2PublicBase: string | null): string {
  switch (classifyRecipeImageUrl(url, r2PublicBase)) {
    case "ours":
      return `<img src="${text(url)}" alt="Recipe photo" />`;
    case "external":
      return `<p class="note">It has a picture from another site, which is not shown here.</p>`;
    case "none":
      return "";
  }
}

function ingredientLine(ingredient: unknown): string {
  if (typeof ingredient !== "object" || ingredient === null) {
    return text(ingredient);
  }
  const { quantity, unit, name } = ingredient as Record<string, unknown>;
  return [quantity, unit, name].map(text).filter(Boolean).join(" ");
}

function decision(recipe: RecipeForReview, token: string): string {
  const form = (action: "take_down" | "put_back", label: string) =>
    `<form method="post" action="/recipe-review">
      <input type="hidden" name="token" value="${text(token)}" />
      <input type="hidden" name="action" value="${action}" />
      <button class="${action}" type="submit">${label}</button>
    </form>`;
  if (recipe.takenDownAt) {
    return recipe.sharedWhenTakenDown
      ? `<p class="status">This recipe is down. Only its author can see it.</p>
    ${form("put_back", "Put it back")}`
      : `<p class="status">Its author can't share this recipe. Only they can see it.</p>
    <p>If you allow sharing again, it stays private until its author shares it.</p>
    ${form("put_back", "Allow sharing again")}`;
  }
  if (recipe.isPublic) {
    return `<p class="status">This recipe is shared. Everyone can see it.</p>
    ${form("take_down", "Take it down")}`;
  }
  return `<p class="status">This recipe is not shared now. Its author keeps it private, but can share it again.</p>
    ${form("take_down", "Block sharing")}`;
}

export function renderRecipeReviewPage(
  recipe: RecipeForReview,
  token: string,
  r2PublicBase: string | null,
): string {
  const reports = RECIPE_REPORT_REASONS.flatMap(({ id, label }) => {
    const count = recipe.reports.find((r) => r.reason === id)?.count;
    return count ? [`<li>${label}: ${count}</li>`] : [];
  });
  const items = (values: string[]) =>
    values.map((v) => `<li>${v}</li>`).join("\n");
  return page(
    "Review a recipe",
    `<h1>${text(recipe.title)}</h1>
    ${decision(recipe, token)}
    <h2>Reports</h2>
    ${reports.length > 0 ? `<ul>${reports.join("\n")}</ul>` : "<p>None.</p>"}
    ${picture(recipe.imageUrl, r2PublicBase)}
    ${recipe.description ? `<p>${text(recipe.description)}</p>` : ""}
    <h2>Ingredients</h2>
    <ul>${items(list(recipe.ingredients).map(ingredientLine))}</ul>
    <h2>Steps</h2>
    <ol>${items(list(recipe.instructions).map(text))}</ol>`,
  );
}

const MESSAGES = {
  invalid: {
    heading: "This link no longer works",
    body: "It may have expired. Links in report emails last 90 days.",
  },
  deleted: {
    heading: "Recipe deleted",
    body: "This recipe has been deleted. There is nothing left to review.",
  },
  error: {
    heading: "Something went wrong",
    body: "Please open the link in the email again in a moment.",
  },
} as const;

export function renderRecipeReviewMessage(
  state: keyof typeof MESSAGES,
): string {
  const { heading, body } = MESSAGES[state];
  return page(heading, `<h1>${heading}</h1>\n    <p>${body}</p>`);
}

/** `title` is fixed copy; `body` is already escaped. */
function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · OCRecipes</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px 16px; background:#f5f5f7; color:#1d1d1f; font-size:16px; line-height:1.5;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
  main { background:#fff; border-radius:20px; padding:24px 20px; max-width:560px; margin:0 auto;
    overflow-wrap:anywhere; }
  h1 { font-size:24px; line-height:1.25; margin:0 0 12px; }
  h2 { font-size:18px; margin:24px 0 8px; }
  p { margin:0 0 12px; }
  ul, ol { margin:0; padding-left:24px; }
  img { display:block; width:100%; height:auto; border-radius:12px; margin:24px 0 12px; }
  .status { font-weight:600; }
  .note { margin-top:24px; opacity:.8; }
  button { width:100%; min-height:48px; border:0; border-radius:12px; padding:12px 24px; cursor:pointer;
    font:inherit; font-weight:600; color:#fff; background:#1d4ed8; }
  button.take_down { background:#b91c1c; }
  button:focus-visible { outline:3px solid currentColor; outline-offset:3px; }
  @media (prefers-color-scheme: dark) { body { background:#000; color:#f5f5f7; } main { background:#1c1c1e; } }
</style>
</head>
<body>
  <main>
    ${body}
  </main>
</body>
</html>`;
}
