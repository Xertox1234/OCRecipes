// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import * as RN from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderComponent } from "../../../test/utils/render-component";
import { ReportRecipeButton } from "../ReportRecipeButton";
import { RECIPE_REPORT_REASONS } from "@shared/constants/recipe-report";

const { mockApiRequest, mockEnqueue } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockEnqueue: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({ apiRequest: mockApiRequest }));
vi.mock("@/lib/offline-queue", () => ({ enqueue: mockEnqueue }));

beforeEach(() => {
  vi.clearAllMocks();
  mockApiRequest.mockResolvedValue(undefined);
  mockEnqueue.mockResolvedValue(undefined);
});

afterEach(() => onlineManager.setOnline(true));

const openMenu = () =>
  fireEvent.click(screen.getByRole("button", { name: "Report this recipe" }));

describe("ReportRecipeButton", () => {
  it("shows the reasons only after a tap", () => {
    renderComponent(<ReportRecipeButton recipeId={7} />);
    expect(screen.queryByText("Unsafe to make or eat")).toBeNull();
    openMenu();
    for (const { label } of RECIPE_REPORT_REASONS) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("sends the reason for this recipe, then thanks the person", async () => {
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(
      screen.getByRole("button", { name: "Unsafe to make or eat" }),
    );

    await waitFor(() =>
      expect(screen.getByText("Reported. Thank you.")).toBeTruthy(),
    );
    expect(mockApiRequest).toHaveBeenCalledWith(
      "POST",
      "/api/recipes/7/report",
      { reason: "unsafe" },
    );
    expect(announce).toHaveBeenCalledWith("Reported. Thank you.");
    expect(mockEnqueue).not.toHaveBeenCalled();
    announce.mockRestore();
  });

  it("Cancel closes the reasons and sends nothing", () => {
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mockApiRequest).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Report this recipe" }),
    ).toBeTruthy();
  });

  it("a failed send says so and keeps the reasons open", async () => {
    mockApiRequest.mockRejectedValueOnce(new Error("offline"));
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));
    await waitFor(() =>
      expect(
        screen.getByText("Couldn't send the report. Please try again."),
      ).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Offensive" })).toBeTruthy();
  });

  it("offline, saves the report to send later and says so", async () => {
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    onlineManager.setOnline(false);
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));

    const saved = "Report saved. We'll send it when you're back online.";
    expect(await screen.findByText(saved)).toBeTruthy();
    expect(mockEnqueue.mock.calls).toEqual([
      [
        {
          endpoint: "/api/recipes/7/report",
          method: "POST",
          body: { reason: "offensive" },
        },
      ],
    ]);
    expect(mockApiRequest).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(saved);
    announce.mockRestore();
  });

  it("offline, says so when the report could not be saved", async () => {
    onlineManager.setOnline(false);
    mockEnqueue.mockRejectedValueOnce(new Error("disk full"));
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));
    expect(
      await screen.findByText("Couldn't send the report. Please try again."),
    ).toBeTruthy();
  });

  it("a second tap while sending does not send twice", async () => {
    mockApiRequest.mockReturnValue(new Promise(() => {}));
    renderComponent(<ReportRecipeButton recipeId={7} />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    await waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
    expect(mockApiRequest).toHaveBeenCalledTimes(1);
  });
});
