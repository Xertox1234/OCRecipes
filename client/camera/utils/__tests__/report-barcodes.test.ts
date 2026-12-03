import { reportBarcodes } from "../report-barcodes";
import type { BarcodeResult } from "../../types";

const a: BarcodeResult = { data: "A", type: "ean13" };
const b: BarcodeResult = { data: "B", type: "ean13" };

describe("reportBarcodes", () => {
  it("hands onBarcodeScanned only the first code, as before", () => {
    const single = vi.fn();
    reportBarcodes([a, b], { onBarcodeScanned: single });
    expect(single).toHaveBeenCalledTimes(1);
    expect(single).toHaveBeenCalledWith(a);
  });

  it("hands onBarcodesScanned every code in the frame, in order", () => {
    const batch = vi.fn();
    reportBarcodes([a, b], { onBarcodesScanned: batch });
    expect(batch).toHaveBeenCalledWith([a, b]);
  });

  it("calls both when both are given", () => {
    const single = vi.fn();
    const batch = vi.fn();
    reportBarcodes([a, b], {
      onBarcodeScanned: single,
      onBarcodesScanned: batch,
    });
    expect(single).toHaveBeenCalledWith(a);
    expect(batch).toHaveBeenCalledWith([a, b]);
  });

  it("calls nothing for an empty frame", () => {
    const single = vi.fn();
    const batch = vi.fn();
    reportBarcodes([], { onBarcodeScanned: single, onBarcodesScanned: batch });
    expect(single).not.toHaveBeenCalled();
    expect(batch).not.toHaveBeenCalled();
  });

  it("does nothing without callbacks", () => {
    expect(() => reportBarcodes([a], {})).not.toThrow();
  });
});
