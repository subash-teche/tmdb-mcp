// Wrap arbitrary data as a text tool result.
export function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }]
  };
}

// Wrap an error as a text tool result.
export function errorResult(err: unknown) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: String((err as Error).message || err) }]
  };
}

// Parse an optional page argument, defaulting to the first page.
export function parsePage(value: unknown, fallback = 1): number {
  return value ? Number(value) : fallback;
}

// Reusable JSON Schema property fragments for tool input schemas.
export function numberProp(description: string) {
  return { type: "number" as const, description };
}

export function stringProp(description: string) {
  return { type: "string" as const, description };
}
