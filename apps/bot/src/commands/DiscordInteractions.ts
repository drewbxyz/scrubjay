import { Discord, type DiscordREST, Ix } from "dfx";
import { handlers } from "dfx/Interactions/handlers";
import { Chunk, Effect } from "effect";
import { sendInteractionResponse } from "./InteractionResponse.js";

export const makeInteractionHandler = <R, E, TE>(
  interactions: Ix.InteractionBuilder<R, E, TE>,
) => {
  const dispatch = handlers<
    R | DiscordREST,
    E | Effect.Error<ReturnType<typeof sendInteractionResponse>>,
    TE,
    void,
    void
  >(interactions.definitions, sendInteractionResponse);
  const commands = Chunk.toReadonlyArray(interactions.definitions).flatMap(
    ([definition]) =>
      definition._tag === "GlobalApplicationCommand"
        ? [definition.command]
        : [],
  );
  const names = new Set(commands.map(({ name }) => name));
  return {
    commands,
    handleInteraction: (interaction: Discord.APIInteraction) => {
      if (
        interaction.type === Discord.InteractionTypes.APPLICATION_COMMAND &&
        (interaction.data.type !== Discord.ApplicationCommandType.CHAT ||
          !names.has(interaction.data.name))
      )
        return Effect.void;

      return Effect.provideService(
        dispatch[interaction.type](interaction),
        Ix.Interaction,
        interaction,
      ).pipe(
        Effect.catchIf(
          (error) =>
            typeof error === "object" &&
            error !== null &&
            "_tag" in error &&
            (error._tag === "DefinitionNotFound" ||
              error._tag === "UnsupportedInteraction"),
          () => Effect.void,
        ),
      );
    },
  };
};
