// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";

import { clearJobs, getJobs } from "@/lib/jobs";
import { useReceiptScan } from "../useReceiptScan";

const m = vi.hoisted(() => ({
  scan: vi.fn(),
  remove: vi.fn((_uri: string) => Promise.resolve()),
}));
vi.mock("@/lib/receipt-scan", () => ({ scanReceipt: m.scan }));
vi.mock("@/lib/reporter", () => ({ reportError: vi.fn() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: m.remove }));
vi.mock("@react-navigation/native", async () => {
  const { useEffect } = await import("react");
  return { useFocusEffect: (run: () => () => void) => useEffect(run, [run]) };
});

const result = { items: [], isPartialExtraction: false, overallConfidence: 1 };

beforeEach(() => {
  act(() => clearJobs());
  vi.clearAllMocks();
});

describe("useReceiptScan", () => {
  it("reads once, also when its pill hands it the same pictures anew", async () => {
    m.scan.mockResolvedValue(result);
    const page = renderHook(({ uris }) => useReceiptScan(uris), {
      initialProps: { uris: ["file:///a.jpg"] },
    });
    expect(page.result.current.state).toBe("reading");
    await waitFor(() => expect(page.result.current.state).toBe("ready"));
    page.rerender({ uris: ["file:///a.jpg"] });
    expect(page.result.current).toMatchObject({ state: "ready", result });
    expect(m.scan).toHaveBeenCalledOnce();
    expect(m.remove).not.toHaveBeenCalled();
    page.unmount();
    expect(m.remove).toHaveBeenCalledOnce();
  });

  it("goes on after the page closes, on the pill", async () => {
    let land = (_: unknown) => {};
    m.scan.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const page = renderHook(() => useReceiptScan(["file:///a.jpg"]));
    expect(getJobs()).toEqual([]);
    page.unmount();
    expect(getJobs()[0]?.state).toBe("running");
    await act(async () => land(result));
    expect(getJobs()[0]?.state).toBe("ready");
  });
});
