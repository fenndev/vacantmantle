import { describe, expect, it } from "vitest";
// Reproduction script is also exercised directly against the WP-18 manifests.
import { planDerivative } from "../scripts/make-derivatives.mjs";

describe("archival derivative dimensions", () => {
  it("keeps a small original or crop at its native resolution", () => {
    expect(planDerivative(800, 1141)).toMatchObject({
      width: 800,
      height: 1141,
    });
    expect(
      planDerivative(800, 1141, { x: 28, y: 30, width: 370, height: 532 }),
    ).toMatchObject({ width: 370, height: 532 });
  });
  it("limits a large portrait or landscape to 1200 on its long edge", () => {
    expect(planDerivative(2400, 3600)).toMatchObject({
      width: 800,
      height: 1200,
    });
    expect(planDerivative(3600, 2400)).toMatchObject({
      width: 1200,
      height: 800,
    });
  });
  it("rejects invalid dimensions and crops outside the original", () => {
    expect(() => planDerivative(0, 10)).toThrow();
    expect(() =>
      planDerivative(800, 1141, { x: 700, y: 30, width: 370, height: 532 }),
    ).toThrow("Crop exceeds source bounds");
    expect(() =>
      planDerivative(800, 1141, { x: -1, y: 0, width: 100, height: 100 }),
    ).toThrow();
  });
});
