import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  classifyLines,
  cheapKind,
  type PrintedLine,
} from "../../pipeline/sources/cce/lines";
import {
  emptyGrammar,
  parseGrammar,
  checkRuns,
  type GrammarEntry,
} from "../../pipeline/sources/cce/grammar";
import { agree, type VisionPage } from "../../pipeline/sources/cce/agreement";
import { snapMonth } from "../../pipeline/sources/cce/fields";
const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/cce/thrilling-lines.json", import.meta.url),
    "utf8",
  ),
) as { imageSha256: string; lines: PrintedLine[] };
const parsed = () =>
  parseGrammar(fixture.lines, emptyGrammar(), 1967, fixture.imageSha256);
const target = () =>
  parsed().entries.find(
    (e) =>
      e.title === "THRILLING COMICS" && e.volume === "1" && e.issue === "2",
  )!;
const vision = (e: GrammarEntry): VisionPage => ({
  identifier: "catalogofcopy19673212libr",
  leaf: 421,
  imageSha256: e.imageSha256,
  imageUrl:
    "https://archive.org/details/catalogofcopy19673212libr/page/n421/mode/1up",
  author: "synthetic-contract-test",
  transcribedAt: "2026-11-07",
  sourceRef: "synthetic-contract.json",
  entries: [
    {
      column: 2,
      title: e.title!,
      claimant: e.claimant! + " (PCW)",
      volume: e.volume,
      issue: e.issue,
      issueDate: e.issueDate,
      originalDate: "11Jan40",
      originalNumber: e.originalRegistration,
      renewalDate: "19Sep67",
      renewalNumber: e.renewalRegistration,
      uncertain: [],
    },
  ],
});
it("reads the measured p404 crop through the line grammar", () => {
  const e = target();
  expect(e).toMatchObject({
    title: "THRILLING COMICS",
    claimant: "Popular Library, Inc.",
    volume: "1",
    issue: "2",
    issueDate: "Mar40",
    originalDate: "1940-01-11",
    originalRegistration: "B444113",
    renewalDate: "1967-09-19",
    renewalRegistration: "R417711",
    reasons: [],
  });
  const provenance = JSON.parse(
    readFileSync(
      new URL("./fixtures/cce/thrilling-provenance.json", import.meta.url),
      "utf8",
    ),
  );
  expect(
    createHash("sha256")
      .update(
        readFileSync(
          new URL("./fixtures/cce/thrilling-comics.png", import.meta.url),
        ),
      )
      .digest("hex"),
  ).toBe(provenance.cropSha256);
});
it("uses text plus measured indentation and rejects the pencil note and arrows", () => {
  const classified = classifyLines(fixture.lines);
  expect(classified.some((l) => l.kind === "title")).toBe(true);
  expect(classified.some((l) => l.kind === "issue")).toBe(true);
  expect(cheapKind("3, Nov39.")).toBe("unknown");
  const note = fixture.lines.filter((l) => /Nov39/i.test(l.text));
  expect(note.length).toBeGreaterThan(0);
  expect(
    parseGrammar(note, emptyGrammar(), 1967, fixture.imageSha256).entries,
  ).toEqual([]);
  expect(parsed().entries.some((e) => e.issueDate === "Nov39")).toBe(false);
});
it("carries an issue across a column/page boundary without forcing an unexpected line", () => {
  const e = target(),
    end = fixture.lines.findIndex((l) => l.ref === e.entryRef.split("..")[0]);
  const first = parseGrammar(
    fixture.lines.slice(0, end + 1),
    emptyGrammar(),
    1967,
    fixture.imageSha256,
  );
  expect(first.context.pending).not.toBeNull();
  const renewal = fixture.lines.find(
    (l) => l.ref === e.entryRef.split("..")[1],
  )!;
  const next = parseGrammar(
    [{ ...renewal, ref: "next-page:col1:line1", column: 1 }],
    first.context,
    1967,
    fixture.imageSha256,
  );
  expect(next.entries[0]?.renewalRegistration).toBe("R417711");
  expect(next.entries[0]?.lineRefs).toContain(e.entryRef.split("..")[0]);
  const broken = parseGrammar(
    [{ ...renewal, kind: "unknown" }],
    first.context,
    1967,
    fixture.imageSha256,
  );
  expect(broken.entries).toEqual([]);
  expect(broken.review[0]?.code).toBe("grammar");
});
it("flags an out-of-sequence registration without repairing its value", () => {
  const a = { ...target(), renewalRegistration: "R417710", reasons: [] },
    b = {
      ...target(),
      entryRef: "synthetic-outlier",
      renewalRegistration: "R999999",
      reasons: [],
    };
  expect(checkRuns([a, b], 1967)).toContainEqual(
    expect.objectContaining({
      code: "run-break",
      entryRef: "synthetic-outlier",
    }),
  );
  expect(b.renewalRegistration).toBe("R999999");
});
it("accepts exact identifying fields on the same image hash", () => {
  const e = target(),
    p = vision(e);
  const result = agree([e], [p]);
  expect(result.accepted[0]).toMatchObject({
    method: "ocr+vision-agree",
    ocrRef: e.entryRef,
    visionRef: "synthetic-contract.json#/entries/0",
    imageSha256: e.imageSha256,
  });
  expect(result.review).toEqual([]);
});
it("retains both readings on disagreement and never accepts a single source", () => {
  const e = target(),
    p = vision(e);
  p.entries[0]!.renewalNumber = "R417712";
  const result = agree([e], [p]);
  expect(result.accepted).toEqual([]);
  expect(result.review[0]).toMatchObject({
    code: "ocr-vision-disagree",
    ocr: e,
    vision: { entry: p.entries[0] },
  });
  expect(agree([e], []).review[0]?.code).toBe("single-source");
  expect(agree([], [vision(e)]).accepted).toEqual([]);
  expect(agree([], [vision(e)]).review[0]?.code).toBe("single-source");
  const wrong = vision(e);
  wrong.imageSha256 = "a".repeat(64);
  expect(agree([e], [wrong]).accepted).toEqual([]);
  const uncertain = vision(e);
  uncertain.entries[0]!.uncertain = ["originalNumber"];
  expect(agree([e], [uncertain]).accepted).toEqual([]);
});
it("audits a unique month snap and leaves ambiguous/unreadable months unknown", () => {
  expect(snapMonth("Scp")).toEqual({
    value: "Sep",
    normalization: "Scp -> Sep",
  });
  expect(snapMonth("Jn").value).toBeNull();
  expect(snapMonth("xyz").value).toBeNull();
});
it("requires one-to-one agreement but stores the vision claimant role", () => {
  const e = target(),
    p = vision(e);
  const duplicate = { ...e, entryRef: "duplicate-ocr-entry" };
  expect(agree([e, duplicate], [p]).accepted).toEqual([]);
  expect(
    agree([e, duplicate], [p]).review.filter(
      (r) => r.code === "ocr-vision-disagree",
    ),
  ).toHaveLength(2);
  p.entries[0]!.claimant = e.claimant + " (PWH)";
  expect(agree([e], [p]).accepted[0]?.entry.role).toBe("PWH");
});
it("keeps both numeric readings and never supplies a missing digit", async () => {
  const { selectReading, finishField } =
    await import("../../pipeline/sources/cce/fields");
  const box = { x: 0, y: 0, width: 100, height: 30 };
  const word = {
    text: "444113",
    confidence: 93,
    left: 0,
    top: 0,
    width: 100,
    height: 30,
  };
  const plan = {
    id: "synthetic-number",
    line: "synthetic-line",
    field: "registration",
    kind: "digits" as const,
    box,
    coarse: { text: "444113", words: [word], confidence: 93 },
  };
  const { coarse: _coarse, ...fieldPlan } = plan;
  const constrained = finishField(fieldPlan, {
    text: "1444113",
    words: [{ ...word, text: "1444113", confidence: 53 }],
    confidence: 53,
  });
  expect(selectReading(plan, constrained)).toMatchObject({
    value: "444113",
    selection: "first-pass",
    readings: { firstPass: { raw: "444113" }, constrained: { raw: "1444113" } },
  });
  const invalid = {
    ...plan,
    field: "year",
    coarse: { ...plan.coarse, text: "1940" },
  };
  expect(
    selectReading(invalid, { ...constrained, field: "year", value: null })
      .value,
  ).toBeNull();
});
it("treats a printed No. header as an absent volume, rather than an unreadable one", () => {
  expect(cheapKind("No.")).toBe("volume");
  expect(cheapKind("CHAIN STORE AGE. Druggist ed. © Publisher")).toBe("title");
  const e = target(),
    end = fixture.lines.findIndex((l) => l.ref === e.entryRef.split("..")[0]);
  const before = parseGrammar(
    fixture.lines.slice(0, end),
    emptyGrammar(),
    1967,
    fixture.imageSha256,
  );
  const label = {
    ...fixture.lines[end]!,
    kind: "volume" as const,
    text: "No.",
    words: [
      { text: "No.", left: 12, top: 12, width: 45, height: 25, confidence: 95 },
    ],
    fields: [],
  };
  const next = parseGrammar(
    [label, ...fixture.lines.slice(end, end + 2)],
    before.context,
    1967,
    fixture.imageSha256,
  );
  expect(next.entries[0]).toMatchObject({
    volume: null,
    issue: "2",
    reasons: [],
  });
});
it("reads a printed day in the issue date and queues an unreadable designation", async () => {
  const { planFields, finishField } =
    await import("../../pipeline/sources/cce/fields");
  const e = target(),
    index = fixture.lines.findIndex((l) => l.ref === e.entryRef.split("..")[0]);
  const header = parseGrammar(
    fixture.lines.slice(0, index),
    emptyGrammar(),
    1967,
    fixture.imageSha256,
  );
  const line = {
    ...fixture.lines[index]!,
    text: "2, 15Mar40. © 11Jan40; B444113.",
    words: [] as PrintedLine["words"],
  };
  let left = 12;
  line.words = line.text.split(" ").map((text) => {
    const w = {
      text,
      left,
      top: 12,
      width: text.length * 15,
      height: 25,
      confidence: 95,
    };
    left += w.width + 15;
    return w;
  });
  line.fields = planFields(line).map((p) => finishField(p, p.coarse!));
  const renewal = fixture.lines[index + 1]!;
  expect(
    parseGrammar([line, renewal], header.context, 1967, fixture.imageSha256)
      .entries[0]?.issueDate,
  ).toBe("15Mar40");
  line.fields = line.fields.filter((f) => !f.field.startsWith("issue"));
  expect(
    parseGrammar([line, renewal], header.context, 1967, fixture.imageSha256)
      .entries[0]?.reasons,
  ).toContain("Unreadable printed issue designation");
});
it("queues a clipped volume prefix instead of treating its surviving no. as absent", () => {
  const e = target(),
    index = fixture.lines.findIndex((l) => l.ref === e.entryRef.split("..")[0]);
  const header = parseGrammar(
    fixture.lines.slice(0, index),
    emptyGrammar(),
    1967,
    fixture.imageSha256,
  );
  const clipped = {
    ...fixture.lines[index]!,
    kind: "volume" as const,
    text: "no.",
    fields: [],
    words: [
      {
        text: "no.",
        left: 200,
        top: 12,
        width: 60,
        height: 25,
        confidence: 95,
      },
    ],
  };
  const r = parseGrammar(
    [clipped, ...fixture.lines.slice(index, index + 2)],
    header.context,
    1967,
    fixture.imageSha256,
  );
  expect(r.review.some((r) => r.reason === "Unreadable volume")).toBe(true);
  expect(r.entries[0]?.reasons).toContain("Low field OCR confidence");
});

it("accepts a G-8-style lost title prefix and stores vision text with both readings", () => {
  const e = {
    ...target(),
    title: "AND HIS BATTLE ACES",
    claimant: null,
    reasons: [
      "Missing printed title/claimant context",
      "Low field OCR confidence",
    ],
  };
  const p = vision(e);
  p.entries[0]!.title = "G-8 AND HIS BATTLE ACES.";
  p.entries[0]!.claimant = "Synthetic vision claimant (PCW)";
  const result = agree([e], [p]);
  expect(result.accepted[0]).toMatchObject({
    titleMatch: "suffix",
    ocr: e,
    vision: p.entries[0],
    entry: {
      title: "G-8 AND HIS BATTLE ACES.",
      claimant: "Synthetic vision claimant (PCW)",
      reasons: [],
    },
  });
  expect(JSON.parse(result.accepted[0]!.entry.rawText)).toEqual(p.entries[0]);
  expect(e.title).toBe("AND HIS BATTLE ACES");
  expect(result.review).toEqual([]);
});
it.each([
  ["‘THE THRILLING   COMICS,’", "Thrilling Comics.", "normalised"],
  ["THRILLING", "THRILLING COMICS", "prefix"],
  ["THRILLING CONICS", "THRILLING COMICS", "edit-distance"],
  ["ABCDEFXX", "ABCDEFGH", "edit-distance"],
])("accepts title variation %s against %s", (ocr, stored, method) => {
  const e = { ...target(), title: ocr },
    p = vision(e);
  p.entries[0]!.title = stored;
  expect(agree([e], [p]).accepted[0]).toMatchObject({
    titleMatch: method,
    entry: { title: stored },
    ocr: { title: ocr },
  });
});
it.each([
  ["ACE", "AXE"],
  ["ABCDEXYZ", "ABCDEFGH"],
  ["THRILLING COMICS", "ENTIRELY DIFFERENT TITLE"],
  ["COMICS EXTRA", "COMICS"],
  ["'  '", "THRILLING COMICS"],
])(
  "rejects unrelated, short or reverse-truncated titles %s / %s",
  (ocr, stored) => {
    const e = { ...target(), title: ocr },
      p = vision(e);
    p.entries[0]!.title = stored;
    expect(agree([e], [p]).review[0]).toMatchObject({
      code: "ocr-vision-disagree",
      differences: ["title"],
    });
  },
);
it("does not require claimant agreement and retains both original spellings", () => {
  const e = target(),
    p = vision(e);
  p.entries[0]!.claimant = "Synthetic different claimant";
  const result = agree([e], [p]);
  expect(result.accepted[0]).toMatchObject({
    entry: { claimant: "Synthetic different claimant" },
    ocr: { claimant: e.claimant },
    vision: { claimant: "Synthetic different claimant" },
  });
});
it.each([
  "originalNumber",
  "renewalNumber",
  "originalDate",
  "renewalDate",
  "volume",
  "issue",
  "issueDate",
] as const)("rejects a difference in exact field %s", (field) => {
  const e = target(),
    p = vision(e);
  const other = {
    originalNumber: "B444114",
    renewalNumber: "R417712",
    originalDate: "12Jan40",
    renewalDate: "20Sep67",
    volume: "2",
    issue: "3",
    issueDate: "Apr40",
  };
  p.entries[0]![field] = other[field];
  const result = agree([e], [p]);
  expect(result.accepted).toEqual([]);
  expect(result.review[0]).toMatchObject({
    code: "ocr-vision-disagree",
    differences: [field],
    ocr: e,
    vision: { entry: p.entries[0] },
  });
});
it.each(["title", "claimant", "originalNumber"])(
  "blocks an uncertain vision %s even when all identifying fields agree",
  (field) => {
    const e = target(),
      p = vision(e);
    p.entries[0]!.uncertain = [field];
    expect(agree([e], [p]).accepted).toEqual([]);
  },
);
