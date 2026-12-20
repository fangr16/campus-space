import { mapException, ZodValidationPipe } from "@campus/nest-common";
import { describe, expect, it } from "vitest";
import { DecisionInputSchema } from "./decision-input";

describe("decision input", () => {
  const pipe = new ZodValidationPipe(DecisionInputSchema);

  function statusFor(value: unknown) {
    try {
      pipe.transform(value);
      return 200;
    } catch (error) {
      return mapException(error).status;
    }
  }

  it("maps rejection without a meaningful comment to 400", () => {
    for (const comment of [undefined, "", "   "]) {
      expect(statusFor({ decision: "REJECTED", comment })).toBe(400);
    }
  });

  it("accepts approval without a comment and trims rejection comments", () => {
    expect(pipe.transform({ decision: "APPROVED" })).toEqual({ decision: "APPROVED" });
    expect(pipe.transform({ decision: "REJECTED", comment: " capacity " })).toEqual({
      decision: "REJECTED",
      comment: "capacity",
    });
  });

  it("maps an unknown decision to 400", () => {
    expect(statusFor({ decision: "PENDING" })).toBe(400);
  });
});
