import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { glob } from "astro/loaders";
import { databaseLoader, databaseExclusionLoader } from "./loaders/database";
import { DatabaseCharacterSchema } from "./lib/database";
import {
  AssetSchema,
  CharacterSchema,
  PublicationSchema,
  RevivalSchema,
  RightsAssessmentSchema,
  SourceSchema,
} from "./schemas";

// One file per entity keeps parallel PRs from conflicting. File name == id.
const json = (dir: string) =>
  glob({ pattern: "**/*.json", base: `./src/content/${dir}` });

export const collections = {
  databaseExclusions: defineCollection({
    loader: databaseExclusionLoader(),
    schema: z.object({ slug: z.string() }),
  }),
  databaseCharacters: defineCollection({
    loader: databaseLoader(),
    schema: DatabaseCharacterSchema,
  }),
  verificationStandard: defineCollection({
    loader: glob({ pattern: "VERIFICATION_STANDARD.md", base: "./docs" }),
  }),
  characters: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/characters" }),
    schema: CharacterSchema,
  }),
  publications: defineCollection({
    loader: json("publications"),
    schema: PublicationSchema,
  }),
  sources: defineCollection({ loader: json("sources"), schema: SourceSchema }),
  rights: defineCollection({
    loader: json("rights"),
    schema: RightsAssessmentSchema,
  }),
  revivals: defineCollection({
    loader: json("revivals"),
    schema: RevivalSchema,
  }),
  assets: defineCollection({ loader: json("assets"), schema: AssetSchema }),
};
