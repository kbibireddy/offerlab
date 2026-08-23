import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { readCompensationInputs } from "./form.js";

const scalarValues = {
  "#currency": "USD",
  "#base": "200000",
  "#growth": "0",
  "#bonusRate": "0",
  "#target": "550000",
  "#stockGrant": "800000",
  "#stockAppreciation": "2"
};

const yearlyValues = {
  "input.vesting": ["10", "10", "40", "40"],
  "input.signon": ["100000", "0", "0", "0"]
};

function rootFixture() {
  return {
    querySelector: vi.fn((selector) => (
      Object.hasOwn(scalarValues, selector) ? { value: scalarValues[selector] } : null
    )),
    querySelectorAll: vi.fn((selector) => (
      (yearlyValues[selector] ?? []).map((value) => ({ value }))
    ))
  };
}

describe("readCompensationInputs", () => {
  it("reads scalar controls and defaults missing yearly fields to zeros", () => {
    const root = rootFixture();

    expect(readCompensationInputs(root)).toEqual({
      currency: "USD",
      base: 200_000,
      growth: 0,
      bonusRate: 0,
      target: 550_000,
      stockGrant: 800_000,
      stockAppreciation: 0.02,
      vesting: [10, 10, 40, 40],
      signon: [100_000, 0, 0, 0],
      refresh: [0, 0, 0, 0],
      otherCash: [0, 0, 0, 0]
    });
    expect(root.querySelectorAll.mock.calls.map(([selector]) => selector)).toEqual([
      "input.vesting",
      "input.signon",
      "input.refresh",
      "input.other-cash"
    ]);
  });

  it("normalizes empty and negative numeric input and defaults currency", () => {
    const root = rootFixture();
    root.querySelector.mockImplementation((selector) => {
      if (selector === "#currency") return { value: "" };
      if (selector === "#base") return { value: "-100" };
      if (Object.hasOwn(scalarValues, selector)) return { value: "" };
      return null;
    });

    expect(readCompensationInputs(root)).toMatchObject({
      currency: "USD",
      base: 0,
      growth: 0,
      bonusRate: 0,
      target: 0,
      stockGrant: 0,
      stockAppreciation: 0
    });
  });

  it("fails clearly when required controls are missing", () => {
    const root = rootFixture();
    root.querySelector.mockReturnValue(null);
    expect(() => readCompensationInputs(root)).toThrow("Missing calculator input: #currency");
  });

  it("keeps exactly four vesting and signing inputs in the shipped page", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const inputTags = [...html.matchAll(/<input\b[^>]*>/g)].map(([tag]) => tag);

    ["vesting", "signon"].forEach((className) => {
      const matchingInputs = inputTags.filter((tag) => (
        new RegExp(`class="[^"]*\\b${className}\\b[^"]*"`).test(tag)
      ));
      expect(matchingInputs, className).toHaveLength(4);
    });
    expect(inputTags.some((tag) => /\brefresh\b/.test(tag) && /type="range"/.test(tag))).toBe(false);
    expect(inputTags.some((tag) => /\bother-cash\b/.test(tag))).toBe(false);
  });
});
