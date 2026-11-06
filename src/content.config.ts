import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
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
