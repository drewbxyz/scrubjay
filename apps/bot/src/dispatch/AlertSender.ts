import { type Discord, DiscordREST } from "dfx";
import { Context, Effect, Layer } from "effect";

export type AlertMessage = Discord.MessageCreateRequest;

export class AlertSender extends Context.Service<
  AlertSender,
  {
    send: (
      channelId: string,
      message: AlertMessage,
    ) => Effect.Effect<void, unknown>;
  }
>()("AlertSender") {}

export const AlertSenderLive = Layer.effect(
  AlertSender,
  Effect.gen(function* () {
    const rest = yield* DiscordREST;
    return {
      send: (channelId, message) =>
        rest.createMessage(channelId, message).pipe(Effect.asVoid),
    };
  }),
);
