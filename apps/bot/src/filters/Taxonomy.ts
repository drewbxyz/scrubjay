import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { sql } from "drizzle-orm";
import { Clock, Context, Effect, Layer, Schedule } from "effect";
import { Database } from "../db/Database.js";
import { ebirdTaxonomy } from "../db/schema.js";

type CachedTaxon = typeof ebirdTaxonomy.$inferSelect;
export type Taxon = Omit<CachedTaxon, "refreshedAt">;

const REFRESH_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 1_000;

// Consider all known exact matches before changing a legacy filter's meaning.
const migrateLegacyFilters = sql`
  with names as (
    select distinct common_name from filtered_species where species_code is null
  ), observed as (
    select distinct o.common_name, o.species_code from observations o join names using (common_name)
  ), current_names as (
    select t.common_name, t.species_code from ebird_taxonomy t join names using (common_name)
  ), candidates as (
    select * from current_names union select * from observed
  ), resolved as (
    select common_name, min(species_code) as species_code
    from candidates group by common_name having count(*) = 1
  ), decisions as (
    select r.common_name, c.species_code
    from resolved r
    join ebird_taxonomy t using (species_code)
    left join current_names c on c.common_name = r.common_name
  ), removed as (
    delete from filtered_species f using decisions d
    where f.species_code is null and f.common_name = d.common_name
    returning f.channel_id, f.common_name, d.species_code
  )
  insert into filtered_species (channel_id, common_name, species_code)
  select channel_id, common_name, species_code from removed
  where species_code is not null
  on conflict (channel_id, species_code) do nothing
`;

export const replaceTaxonomy = Effect.fn("Taxonomy.replace")(function* (
  rows: readonly Taxon[],
  refreshedAt: Date,
) {
  const db = yield* Database;
  yield* db.transaction((tx) =>
    Effect.gen(function* () {
      yield* tx.delete(ebirdTaxonomy);
      for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
        yield* tx.insert(ebirdTaxonomy).values(
          rows.slice(offset, offset + BATCH_SIZE).map((row) => ({
            ...row,
            refreshedAt,
          })),
        );
      }
      yield* tx.execute(migrateLegacyFilters);
    }),
  );
});

export class Taxonomy extends Context.Service<
  Taxonomy,
  { readonly entries: () => ReadonlyMap<string, Taxon> }
>()("Taxonomy") {}

export const TaxonomyLive = Layer.effect(
  Taxonomy,
  Effect.gen(function* () {
    const db = yield* Database;
    const client = yield* EBirdClient;
    const stored = yield* db.select().from(ebirdTaxonomy);
    let entries = new Map<string, Taxon>(
      stored.map((row) => [row.speciesCode, row]),
    );
    let refreshedAt = stored[0]?.refreshedAt.getTime();

    const refresh = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (refreshedAt !== undefined && now - refreshedAt < REFRESH_INTERVAL_MS)
        return;

      const taxa = yield* client.taxonomy;
      const rows = taxa.map(({ category, comName, sciName, speciesCode }) => ({
        category,
        commonName: comName,
        scientificName: sciName,
        speciesCode,
      }));
      // Guard against silently replacing a full catalog with a partial response.
      if (rows.length < 0.9 * entries.size) {
        return yield* Effect.fail(
          new Error("eBird taxonomy is unexpectedly small"),
        );
      }

      yield* replaceTaxonomy(rows, new Date(now));
      entries = new Map(rows.map((row) => [row.speciesCode, row]));
      refreshedAt = now;
      yield* Effect.logInfo("eBird taxonomy refreshed", { taxa: rows.length });
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("eBird taxonomy refresh failed", error),
      ),
    );

    yield* Effect.forkScoped(
      refresh.pipe(Effect.repeat(Schedule.spaced("1 day"))),
    );
    return { entries: () => entries };
  }),
);
