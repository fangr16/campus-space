import { describe, expect, it } from "vitest";
import { assertStrongSecret, authOptionsFromEnv, MIN_SECRET_LENGTH } from "./auth-options";

const strong = (seed: string) => seed.repeat(MIN_SECRET_LENGTH);

describe("authOptionsFromEnv", () => {
  it("reads both secrets trimmed, with an 8-hour token unless told otherwise", () => {
    expect(authOptionsFromEnv({ JWT_SECRET: " jwt ", INTERNAL_SERVICE_TOKEN: " svc " })).toEqual({
      jwtSecret: "jwt",
      internalToken: "svc",
      expiresIn: "8h",
    });
    expect(
      authOptionsFromEnv({ JWT_SECRET: "j", INTERNAL_SERVICE_TOKEN: "s", JWT_EXPIRES_IN: " 1h " })
        .expiresIn,
    ).toBe("1h");
  });

  it("fails fast when either secret is missing or blank", () => {
    expect(() => authOptionsFromEnv({ INTERNAL_SERVICE_TOKEN: "s" })).toThrow("JWT_SECRET");
    expect(() => authOptionsFromEnv({ JWT_SECRET: "j", INTERNAL_SERVICE_TOKEN: "  " })).toThrow(
      "INTERNAL_SERVICE_TOKEN",
    );
  });

  it("in production refuses short, placeholder and identical secrets, and accepts strong ones", () => {
    const prod = (jwt: string, svc: string) =>
      authOptionsFromEnv({ NODE_ENV: "production", JWT_SECRET: jwt, INTERNAL_SERVICE_TOKEN: svc });
    expect(() => prod("short", strong("b"))).toThrow("at least");
    expect(() => prod(strong("a"), `REPLACE_${strong("b")}`)).toThrow("placeholder");
    expect(() => prod(strong("a"), strong("a"))).toThrow("must differ");
    expect(prod(strong("a"), strong("b")).jwtSecret).toBe(strong("a"));
  });
});

describe("assertStrongSecret", () => {
  it("catches every placeholder prefix whatever its case", () => {
    for (const prefix of ["replace_", "DEV-ONLY", "ChangeMe", "change-me"]) {
      expect(() => assertStrongSecret("X", `${prefix}${strong("z")}`)).toThrow("placeholder");
    }
    expect(() => assertStrongSecret("X", strong("z"))).not.toThrow();
  });
});
