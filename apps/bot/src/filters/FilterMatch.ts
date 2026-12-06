import { and, eq, isNull, or, type SQLWrapper } from "drizzle-orm";
import { filteredSpecies, observations } from "../db/schema.js";

export const filterMatchesObservation = (channelId: string | SQLWrapper) =>
  and(
    eq(filteredSpecies.channelId, channelId),
    or(
      eq(filteredSpecies.speciesCode, observations.speciesCode),
      and(
        isNull(filteredSpecies.speciesCode),
        eq(filteredSpecies.commonName, observations.comName),
      ),
    ),
  );
