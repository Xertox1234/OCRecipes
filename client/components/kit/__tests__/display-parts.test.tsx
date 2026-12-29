// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { MacroBar } from "../MacroBar";
import { Stat } from "../Stat";
import { Ring } from "../Ring";
import { Section } from "../Layout";
import { KitText } from "../KitText";

describe("kit display parts", () => {
  it("Stat reads its label, value and spoken unit as one", () => {
    renderComponent(
      <Stat label="Protein" value={38} unit="g" spokenUnit="grams" />,
    );
    expect(screen.getByLabelText("Protein, 38 grams")).toBeDefined();
  });

  it("Stat says 'no value' instead of reading a dash", () => {
    renderComponent(<Stat label="Calories" value={Number.NaN} unit="kcal" />);
    expect(screen.getByLabelText("Calories, no value")).toBeDefined();
  });

  // White on the white page, and the orange labels fail on a grey fill.
  it("a Stat tile is outlined, with no fill", () => {
    renderComponent(<Stat label="Protein" value={38} tile />);
    const tile = screen.getByLabelText("Protein, 38").style;
    expect(tile.borderWidth).toBe("1px");
    expect(tile.borderColor).not.toBe("");
    expect(tile.backgroundColor).toBe("");
  });

  it("MacroBar reads every macro by name, not by colour", () => {
    renderComponent(<MacroBar protein={38} carbs={72} fat={21} />);
    expect(
      screen.getByLabelText("Protein 38 grams, carbs 72 grams, fat 21 grams"),
    ).toBeDefined();
    expect(screen.getByText("Fat 21 g")).toBeDefined();
  });

  it("Ring shows what is left, or how far over the goal", () => {
    const { unmount } = renderComponent(
      <Ring label="Calories" value={1350} goal={2000} unit="kcal" />,
    );
    expect(screen.getByText("650")).toBeDefined();
    expect(screen.getByText("kcal left")).toBeDefined();
    unmount();
    renderComponent(
      <Ring label="Calories" value={2300} goal={2000} unit="kcal" />,
    );
    expect(screen.getByText("300")).toBeDefined();
    expect(screen.getByText("kcal over")).toBeDefined();
  });

  it("Ring with no goal shows a dash and 'no goal', not '0 left'", () => {
    renderComponent(<Ring label="Calories" value={500} goal={0} unit="kcal" />);
    expect(screen.getByText("–")).toBeDefined();
    expect(screen.getByText("no goal")).toBeDefined();
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByText("kcal left")).toBeNull();
  });

  it("Ring can be a picture alone, for a row that says the numbers", () => {
    renderComponent(
      <Ring label="Calories" value={2300} goal={2000} unit="kcal" bare />,
    );
    expect(screen.queryByText("300")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("Section titles and KitText titles are headers", () => {
    renderComponent(
      <Section title="Stats">
        <KitText variant="title">Smoothie</KitText>
      </Section>,
    );
    expect(screen.getAllByRole("header")).toHaveLength(2);
  });

  it("a Section has a card's outline and no fill, a plain one neither", () => {
    renderComponent(
      <>
        <Section>
          <KitText>card</KitText>
        </Section>
        <Section tone="plain">
          <KitText>plain</KitText>
        </Section>
      </>,
    );
    const card = screen.getByText("card").parentElement!.style;
    expect(card.borderWidth).toBe("1px");
    expect(card.borderRadius).toBe("16px");
    expect(card.backgroundColor).toBe("");
    const plain = screen.getByText("plain").parentElement!.style;
    expect(plain.borderWidth).toBe("");
  });
});
