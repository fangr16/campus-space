import { describe, expect, it } from "vitest";
import { closureOf, conflictsHeld, cycleThrough, pairOf, rolesReaching } from "./role-rules";

// senior -> the roles it inherits
const inherits = new Map<string, string[]>([
  ["head", ["librarian"]],
  ["librarian", ["student"]],
  ["auditor", []],
]);

describe("closureOf (RBAC1)", () => {
  it("adds every role inherited however far down, once each", () => {
    expect([...closureOf(["head"], inherits)].sort()).toEqual(["head", "librarian", "student"]);
    expect([...closureOf(["auditor", "student"], inherits)].sort()).toEqual(["auditor", "student"]);
    expect([...closureOf([], inherits)]).toEqual([]);
  });

  it("stops on a circle rather than looping forever", () => {
    const loop = new Map([
      ["a", ["b"]],
      ["b", ["a"]],
    ]);
    expect([...closureOf(["a"], loop)].sort()).toEqual(["a", "b"]);
  });
});

describe("cycleThrough", () => {
  it("names the role through which an inheritance would come back to itself", () => {
    expect(cycleThrough("student", ["head"], inherits)).toBe("head");
    expect(cycleThrough("student", ["student"], inherits)).toBe("student");
  });

  it("lets a role inherit anything that does not lead back to it", () => {
    expect(cycleThrough("auditor", ["head"], inherits)).toBeNull();
    // Changing a role's own list replaces what it inherited before.
    expect(cycleThrough("librarian", ["auditor"], inherits)).toBeNull();
  });
});

describe("conflictsHeld (static separation of duty)", () => {
  const conflicts = [pairOf("student", "auditor"), pairOf("maintainer", "approver")];

  it("finds a conflict held directly or through an inherited role", () => {
    expect(conflictsHeld(["head", "auditor"], inherits, conflicts)).toEqual([
      ["auditor", "student"],
    ]);
    expect(conflictsHeld(["approver", "maintainer"], inherits, conflicts)).toEqual([
      ["approver", "maintainer"],
    ]);
  });

  it("finds nothing when no two held roles are in conflict", () => {
    expect(conflictsHeld(["head", "approver"], inherits, conflicts)).toEqual([]);
  });

  it("stores each pair in alphabetical order", () => {
    expect(pairOf("b", "a")).toEqual(["a", "b"]);
    expect(pairOf("a", "b")).toEqual(["a", "b"]);
  });
});

describe("rolesReaching", () => {
  it("lists the role and every role above it, nothing beside it", () => {
    const all = ["head", "librarian", "student", "auditor"];
    expect(rolesReaching("student", all, inherits).sort()).toEqual([
      "head",
      "librarian",
      "student",
    ]);
    expect(rolesReaching("auditor", all, inherits)).toEqual(["auditor"]);
  });
});
