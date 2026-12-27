import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { contrastRatio } from "../../../../../test/utils/wcag-contrast";
import { suggestionColors } from "../quick-replies-utils";

describe("suggestionColors", () => {
  const sets = ACCENT_IDS.flatMap((id) =>
    (["light", "dark"] as const).map((scheme) => [id, scheme] as const),
  );

  it.each(sets)("reads on the chat's page (%s, %s)", (id, scheme) => {
    const theme = themeFor(scheme, id);
    const { text } = suggestionColors(theme);
    for (const page of [theme.backgroundRoot, theme.backgroundDefault])
      expect(contrastRatio(text, page)).toBeGreaterThanOrEqual(4.5);
  });

  it("outlines only the colours that look like text", () => {
    const outlined = sets.filter(
      ([id, scheme]) => suggestionColors(themeFor(scheme, id)).outline,
    );
    expect(outlined.map((s) => s.join(" "))).toEqual([
      "lemon light",
      "lemon dark",
      "black light",
      "black dark",
    ]);
  });
});
