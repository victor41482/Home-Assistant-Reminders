import { describe, expect, it } from "vitest";

import { displayColor } from "./colors";

describe("colors", () => {
  it("maps stored colors to dark variants", () => {
    expect(displayColor("#0088ff", false)).toBe("#0088FF");
    expect(displayColor("#0088FF", true)).toBe("#0091FF");
    // Lists created with older palette values follow along.
    expect(displayColor("#007AFF", true)).toBe("#0091FF");
    expect(displayColor("#FF9500", false)).toBe("#FF8D28");
    expect(displayColor("#123456", true)).toBe("#123456");
  });
});
