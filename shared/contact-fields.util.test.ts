import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sourceKindProperty } from "./contact-fields.util.ts";

describe("sourceKindProperty", () => {
  it("tags contacts as coming from n8n unless the user picks another source", () => {
    // Act
    const property = sourceKindProperty({ operations: ["addToAgent"] });

    // Assert
    assert.equal(property.default, "n8n");
    assert.ok(property.options?.some((option) => "value" in option && option.value === "n8n"));
  });
});
