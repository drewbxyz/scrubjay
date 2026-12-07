import { HttpServerResponse } from "effect/http";

export const errorResponse = (status: number, error: string) =>
  HttpServerResponse.jsonUnsafe({ error }, { status });
