import type { PrintedLine, Box, FieldRead, Gray } from "./lines.ts";
import type { Read } from "./engine.ts";
export interface PlannedField {
  id: string;
  line: string;
  field: string;
  kind: "text" | "digits" | "month" | "prefix";
  box: Box;
  coarse?: Read;
}
const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1]! + 1,
        row[j]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length]!;
}
export function snapMonth(raw: string): {
  value: string | null;
  normalization?: string;
} {
  const text = raw.trim().replace(/[. ]/g, "").toLowerCase();
  const exact = months.find((m) => m.toLowerCase() === text);
  if (exact) return { value: exact };
  const near = months.filter((m) => editDistance(text, m.toLowerCase()) <= 1);
  return near.length === 1
    ? { value: near[0]!, normalization: `${raw} -> ${near[0]}` }
    : { value: null };
}
export function planFields(line: PrintedLine, image?: Gray): PlannedField[] {
  const glyphs: ({ char: string; box: Box } | null)[] = [];
  let text = "";
  for (const [index, w] of line.words.entries()) {
    if (index) {
      glyphs.push(null);
      text += " ";
    }
    const chars = [...w.text],
      pitch = w.width / (chars.length - (/[.,;:]$/.test(w.text) ? 0.5 : 0));
    const runs: { left: number; right: number }[] = [];
    if (image) {
      let start = -1,
        last = -1;
      for (let x = Math.floor(w.left); x < Math.ceil(w.left + w.width); x++) {
        let ink = 0;
        for (let y = Math.floor(w.top); y < Math.ceil(w.top + w.height); y++)
          if (image.pixels[y * image.width + x]! < 200) ink++;
        if (ink) {
          if (start < 0) start = x;
          last = x;
        } else if (start >= 0 && x - last > 1) {
          runs.push({ left: start, right: last + 1 });
          start = -1;
        }
      }
      if (start >= 0) runs.push({ left: start, right: last + 1 });
    }
    for (let i = 0; i < chars.length; i++) {
      const run = runs.length === chars.length ? runs[i] : undefined;
      glyphs.push({
        char: chars[i]!,
        box: {
          x: run?.left ?? w.left + i * pitch,
          y: w.top,
          width: run
            ? run.right - run.left
            : Math.min(pitch, w.left + w.width - (w.left + i * pitch)),
          height: w.height,
        },
      });
      text += chars[i]!;
    }
  }
  const plans: PlannedField[] = [];
  const add = (
    field: string,
    kind: PlannedField["kind"],
    start: number,
    end: number,
  ) => {
    const chars = glyphs
      .slice(start, end)
      .filter((g): g is NonNullable<typeof g> => g !== null && g.box.width > 0);
    if (!chars.length) return;
    const x = Math.min(...chars.map((g) => g.box.x)),
      y = Math.min(...chars.map((g) => g.box.y)),
      right = Math.max(...chars.map((g) => g.box.x + g.box.width)),
      bottom = Math.max(...chars.map((g) => g.box.y + g.box.height));
    const selectedWords = line.words.filter(
      (w) => w.left + w.width > x && w.left < right,
    );
    const coarse = {
      text: text.slice(start, end).trim(),
      words: selectedWords,
      confidence: selectedWords.length
        ? selectedWords.reduce((sum, w) => sum + w.confidence, 0) /
          selectedWords.length
        : 0,
    };
    plans.push({
      id: line.ref + ":" + field,
      line: line.ref,
      field,
      kind,
      coarse,
      box: {
        x: Math.max(0, Math.floor(x) - 1),
        y: Math.max(0, Math.floor(y) - 2),
        width: Math.ceil(right - x) + 2,
        height: Math.ceil(bottom - y) + 4,
      },
    });
  };
  const capture = (
    field: string,
    kind: PlannedField["kind"],
    m: RegExpExecArray,
    index: number,
  ) => {
    const range = m.indices?.[index];
    if (range) add(field, kind, range[0], range[1]);
  };
  if (line.kind === "title") {
    const marker = text.search(/[©@€]/);
    add("title", "text", 0, marker < 0 ? text.length : marker);
    if (marker >= 0) add("claimant", "text", marker + 1, text.length);
  } else if (line.kind === "continuation")
    add("continuation", "text", 0, text.length);
  else if (line.kind === "volume") {
    const m = /^v[.,\s]*([A-Za-z0-9]+)\s*[,.;]?\s*no/di.exec(text);
    if (m) capture("volume", "digits", m, 1);
    if (!plans.length && image) {
      const runs: { left: number; right: number }[] = [];
      let start = -1,
        last = -1;
      for (let x = 0; x < image.width; x++) {
        let ink = 0;
        for (let y = 0; y < image.height; y++)
          if (image.pixels[y * image.width + x]! < 200) ink++;
        if (ink) {
          if (start < 0) start = x;
          last = x;
        } else if (start >= 0 && x - last > 2) {
          runs.push({ left: start, right: last + 1 });
          start = -1;
        }
      }
      if (start >= 0) runs.push({ left: start, right: last + 1 });
      const widths = runs.map((r) => r.right - r.left).sort((a, b) => a - b),
        typical = widths[Math.floor(widths.length / 2)] ?? 0;
      if (
        runs.length >= 7 &&
        runs.length <= 10 &&
        runs[1]!.right - runs[1]!.left < typical * 0.7 &&
        runs.at(-1)!.right - runs.at(-1)!.left < typical * 0.7
      ) {
        const middle = runs.slice(2, -4),
          left = middle[0]!.left,
          right = middle.at(-1)!.right;
        plans.push({
          id: line.ref + ":volume",
          line: line.ref,
          field: "volume",
          kind: "digits",
          box: {
            x: Math.max(0, left - 1),
            y: 0,
            width: right - left + 2,
            height: image.height,
          },
        });
      }
    }
  } else if (line.kind === "issue" || line.kind === "renewal") {
    const reg = /\b([BR8][F]?)([A-Za-z0-9]{4,8})[.,;]?/dgi;
    const matches = [...text.matchAll(reg)];
    let registration = matches.at(-1);
    if (!registration) {
      const m = /\b([A-Za-z0-9])([A-Za-z0-9]{5,8})[.,;]?\s*$/d.exec(text);
      if (m) registration = m;
    }
    if (registration) {
      capture("prefix", "prefix", registration, 1);
      capture("registration", "digits", registration, 2);
    }
    const dates = [
      ...text.matchAll(
        /\b([A-Za-z0-9]{1,2})\s*([A-Za-z0-9]{3})\s*([A-Za-z0-9]{2})(?![A-Za-z0-9])/dg,
      ),
    ];
    const date = dates
      .filter((m) => !registration || m.index! < registration.index!)
      .at(-1);
    if (date) {
      capture("day", "digits", date, 1);
      capture("month", "month", date, 2);
      capture("year", "digits", date, 3);
    }
    if (line.kind === "issue") {
      const number = /^\s*([0-9OIlSU]+)\s*[,.;]/d.exec(text);
      if (number) capture("issue", "digits", number, 1);
      else if (
        line.words[0] &&
        line.words[0].text.length <= 3 &&
        line.words[1] &&
        /[A-Za-z].*[0-9OIlSU]/.test(line.words[1].text)
      ) {
        const first = line.words[0];
        const n = first.text.length;
        const shapes = glyphs
          .slice(0, n)
          .filter((g): g is NonNullable<typeof g> => g !== null);
        const last = shapes.at(-1);
        const width = shapes[0]?.box.width ?? 0;
        add(
          "issue",
          "digits",
          0,
          last && last.box.width < width * 0.65 ? n - 1 : n,
        );
      }
      const cutoff = text.search(/[©@€]/),
        prefix = text.slice(
          0,
          cutoff < 0 ? (date?.index ?? text.length) : cutoff,
        );
      const issuedate =
        /\b(?:([0-9]{1,2})\s*)?([A-Za-z]{3})\s*([A-Za-z0-9]{2})(?![A-Za-z0-9])/d.exec(
          prefix,
        );
      if (issuedate) {
        if (issuedate[1]) capture("issueDay", "digits", issuedate, 1);
        capture("issueMonth", "month", issuedate, 2);
        capture("issueYear", "digits", issuedate, 3);
      }
    }
  }
  return plans;
}
export function finishField(plan: PlannedField, read: Read): FieldRead {
  if (
    plan.kind === "prefix" &&
    plan.coarse &&
    /^(B|BF|R)$/i.test(plan.coarse.text) &&
    (read.confidence < 80 ||
      read.text.trim().toUpperCase() === plan.coarse.text.toUpperCase())
  )
    read = plan.coarse;
  if (
    plan.kind === "text" &&
    plan.coarse &&
    plan.coarse.confidence >= 80 &&
    plan.coarse.confidence > read.confidence
  )
    read = plan.coarse;
  const raw = read.text.trim();
  let value: string | null = null,
    normalization: string | undefined;
  if (plan.kind === "digits")
    value = /^\d+$/.test(raw.replace(/\s/g, ""))
      ? raw.replace(/\s/g, "")
      : null;
  else if (plan.kind === "prefix")
    value = /^(?:B|BF|R)$/.test(raw.replace(/\s/g, "").toUpperCase())
      ? raw.replace(/\s/g, "").toUpperCase()
      : null;
  else if (plan.kind === "month") ({ value, normalization } = snapMonth(raw));
  else value = raw || null;
  const nameWords =
    plan.kind === "text"
      ? read.words.filter((w) => !/^\([a-z]{2,4}\)[.]?$/i.test(w.text))
      : read.words;
  const confidence = nameWords.length
    ? plan.kind === "text"
      ? nameWords.reduce((s, w) => s + w.confidence, 0) / nameWords.length
      : Math.min(...nameWords.map((w) => w.confidence))
    : read.confidence;
  return {
    field: plan.field,
    raw,
    value,
    confidence,
    words: read.words,
    box: plan.box,
    ...(normalization ? { normalization } : {}),
  };
}

/** Keep both independent OCR readings. A source-format constraint validates a
 * candidate; it never supplies or repairs a digit. */
export function selectReading(
  plan: PlannedField,
  constrained: FieldRead,
): FieldRead {
  if (!plan.coarse || plan.kind === "prefix" || plan.kind === "text")
    return constrained;
  const { coarse, ...fieldPlan } = plan;
  const firstPass = finishField(fieldPlan, coarse);
  const valid = (read: FieldRead) => {
    if (read.value === null) return false;
    if (plan.kind === "month") return true;
    if (plan.field === "day" || plan.field === "issueDay")
      return (
        /^\d{1,2}$/.test(read.value) &&
        Number(read.value) >= 1 &&
        Number(read.value) <= 31
      );
    if (/year$/i.test(plan.field)) return /^\d{2}$/.test(read.value);
    if (plan.field === "registration") return /^\d{1,6}$/.test(read.value);
    return /^\d+$/.test(read.value);
  };
  const selected =
    valid(firstPass) &&
    (!valid(constrained) || firstPass.confidence > constrained.confidence)
      ? firstPass
      : constrained;
  return {
    ...selected,
    box: constrained.box,
    selection: selected === firstPass ? "first-pass" : "constrained",
    readings: {
      firstPass: {
        raw: firstPass.raw,
        value: firstPass.value,
        confidence: firstPass.confidence,
      },
      constrained: {
        raw: constrained.raw,
        value: constrained.value,
        confidence: constrained.confidence,
      },
    },
  };
}
export function selectLineReadings(line: PrintedLine): PrintedLine {
  const plans = planFields(line);
  return {
    ...line,
    fields: line.fields.map((f) => {
      const plan = plans.find((p) => p.field === f.field);
      return plan ? selectReading(plan, f) : f;
    }),
  };
}
