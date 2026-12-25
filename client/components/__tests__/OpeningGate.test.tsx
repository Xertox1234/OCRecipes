// @vitest-environment jsdom
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../test/utils/render-component";
import { OpeningGate } from "../OpeningGate";

const auth = vi.hoisted(() => ({ isLoading: true }));
vi.mock("@/context/AuthContext", () => ({ useAuthContext: () => auth }));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ theme: { backgroundRoot: "#123456" } }),
}));

describe("OpeningGate", () => {
  beforeEach(() => {
    auth.isLoading = true;
  });

  it("gives the page's colour, but only once sign-in is settled", () => {
    const onReady = vi.fn();
    const view = renderComponent(<OpeningGate onReady={onReady} />);
    expect(onReady).not.toHaveBeenCalled();

    auth.isLoading = false;
    view.rerender(<OpeningGate onReady={onReady} />);
    expect(onReady).toHaveBeenCalledExactlyOnceWith("#123456");
  });
});
