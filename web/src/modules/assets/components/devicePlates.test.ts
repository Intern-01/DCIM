import { expect, test } from "vitest";

import { passiveKind } from "./devicePlates";

test("a passive panel is drawn as what its model says, or else its name", () => {
  expect(passiveKind({ name: "X-1", modelName: "Blanking panel 1U" })).toBe("blank");
  expect(passiveKind({ name: "X-1", modelName: "Cable manager 1U" })).toBe("cable");
  expect(passiveKind({ name: "BP-A04-1", modelName: "Patch panel 24 port" })).toBe("patch");
  expect(passiveKind({ name: "BP-A04-1" })).toBe("blank");
  expect(passiveKind({ name: "CM-A04", modelName: null })).toBe("cable");
  expect(passiveKind({ name: "PP-A04" })).toBe("patch");
});
