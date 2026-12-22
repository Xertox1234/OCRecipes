// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { Alert, Linking } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { DataSourceCredit } from "../DataSourceCredit";
import { DATA_SOURCES_URL } from "@/constants/legal";

describe("DataSourceCredit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("names Open Food Facts and its licence, and opens the data sources page", () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    renderComponent(<DataSourceCredit />);

    const link = screen.getByRole("link", {
      name: /Open Food Facts.*Open Database License/,
    });
    fireEvent.click(link);

    expect(DATA_SOURCES_URL).toMatch(/#data-sources$/);
    expect(openURL).toHaveBeenCalledWith(DATA_SOURCES_URL);
  });

  it("shows the address when the page cannot be opened", async () => {
    vi.spyOn(Linking, "openURL").mockRejectedValue(new Error("no browser"));
    const alert = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    renderComponent(<DataSourceCredit />);

    fireEvent.click(screen.getByRole("link"));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Unable to open link",
        expect.stringContaining(DATA_SOURCES_URL),
      ),
    );
  });
});
