import { describe, expect, it } from "vitest";
import { AssetSchema, RightsAssessmentSchema } from "../src/schemas";

const base = {
  id: "x",
  characterId: "stardust",
  assetType: "worksheet",
  title: "Worksheet",
  fileType: "text/markdown",
  creator: "Vacant Mantle",
  rightsBasis: "Original editorial material",
};

describe("AssetSchema gating", () => {
  it("rejects a downloadable asset without a local file", () => {
    const r = AssetSchema.safeParse({
      ...base,
      originalEditorial: true,
      downloadEnabled: true,
    });
    expect(r.success).toBe(false);
  });

  it("rejects our license on historical material", () => {
    const r = AssetSchema.safeParse({
      ...base,
      assetType: "archival-scan",
      originalEditorial: false,
      license: "CC-BY-4.0",
      downloadEnabled: false,
    });
    expect(r.success).toBe(false);
  });

  it("accepts an original worksheet with a license and file", () => {
    const r = AssetSchema.safeParse({
      ...base,
      originalEditorial: true,
      license: "CC-BY-4.0",
      localPath: "/downloads/x.md",
      downloadEnabled: true,
    });
    expect(r.success).toBe(true);
  });
});

describe("RightsAssessmentSchema enforcement context", () => {
  const rights = {
    id: "r",
    subjectType: "character",
    subjectId: "black-terror",
    territory: "US",
    status: "disputed",
    assessedAt: "2026-11-06",
    reviewedAt: "2026-11-06",
    scope: "Scope",
    rationale: "Rationale",
    trademarkSearchStatus: "not-researched",
  };

  it("is optional", () => {
    expect(RightsAssessmentSchema.safeParse(rights).success).toBe(true);
  });

  it("requires at least one cited source", () => {
    const r = RightsAssessmentSchema.safeParse({
      ...rights,
      enforcementContext: { summary: "No known enforcement.", evidenceIds: [] },
    });
    expect(r.success).toBe(false);
  });
});
