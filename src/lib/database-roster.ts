/** Convert database records to the existing compact roster contract. */
import type { DatabaseCharacter, VerificationScreen } from "./database";
import type { RosterEntry } from "./roster";
import { decadeOf, sortRoster } from "./roster";

export function databaseRosterEntry(c: DatabaseCharacter): RosterEntry {
  return {
    slug: c.slug,
    name: c.name,
    aliases: c.aliases,
    summary: c.description?.pitch ?? "Not established",
    originCountry: c.originCountry ?? "",
    debutYear: c.debut?.year ?? null,
    debutLabel:
      c.debut?.coverDate ?? (c.debut?.year ? String(c.debut.year) : null),
    decade: decadeOf(c.debut?.year),
    archetypes: [],
    assessments: [],
    researchCase: false,
    featured: false,
    verification: c.verification,
    firstAppearanceLabel: firstIssueLabel(c),
    fixture: c.fixture,
  };
}

/** Exact slug identity only. Editorial fields win, screen output remains intact. */
export function mergeDatabaseRoster(
  database: readonly DatabaseCharacter[],
  editorial: readonly RosterEntry[],
  excluded: ReadonlySet<string> = new Set(),
): RosterEntry[] {
  const entries = new Map(
    database
      .filter((c) => !excluded.has(c.slug))
      .map((c) => [c.slug, databaseRosterEntry(c)]),
  );
  for (const e of editorial) {
    if (excluded.has(e.slug)) continue;
    const imported = entries.get(e.slug);
    entries.set(e.slug, {
      ...imported,
      ...e,
      ...(imported?.verification
        ? { verification: imported.verification }
        : {}),
    });
  }
  return sortRoster([...entries.values()]);
}

export function firstIssueLabel(c: DatabaseCharacter): string {
  return c.debut
    ? `${c.debut.series ?? "Not established"}${c.debut.number ? ` #${c.debut.number}` : ""}`
    : "Not established";
}

export type { VerificationScreen };

/** Only supplied editorial fields win; absent fields retain imported evidence. */
export function applyEditorialFields(
  database: DatabaseCharacter,
  editorial: {
    name?: string;
    originCountry?: string;
    aliases?: string[];
    pitch?: string;
    overview?: string;
  },
): DatabaseCharacter {
  return {
    ...database,
    ...(editorial.name !== undefined ? { name: editorial.name } : {}),
    ...(editorial.originCountry !== undefined
      ? { originCountry: editorial.originCountry }
      : {}),
    ...(editorial.aliases !== undefined ? { aliases: editorial.aliases } : {}),
    description:
      database.description ||
      editorial.pitch !== undefined ||
      editorial.overview !== undefined
        ? {
            kind: database.description?.kind ?? "prose",
            generatedAt:
              editorial.pitch !== undefined || editorial.overview !== undefined
                ? null
                : (database.description?.generatedAt ?? null),
            pitch:
              editorial.pitch ??
              database.description?.pitch ??
              "Not established",
            overview:
              editorial.overview ??
              database.description?.overview ??
              "Not established",
          }
        : null,
  };
}
