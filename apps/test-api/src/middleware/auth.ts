const apiKeys = new Set(["test-api-key", "dev-key-123"]);

export function isValidApiKey(apiKey: string) {
  return apiKeys.has(apiKey);
}
