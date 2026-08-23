import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  appreciatedEquityValue,
  buildHistogramBins,
  buildSteppedValues,
  calculateCompensationYears,
  classifyPackageMix,
  compareToTarget,
  DEFAULT_SCENARIO_LIMIT,
  generateScenarios,
  roundMoney,
  scenarioCarryIn,
  scenarioExtent,
  scenarioMetricValue,
  summarizeCompensation,
  YEAR_COUNT,
  validateScenarioConfig,
  vestingTotal,
  vestingYearCount
} from "./calculator.js";

const input = (overrides = {}) => ({
  base: 200_000,
  growth: 0.03,
  bonusRate: 0.15,
  target: 500_000,
  stockGrant: 800_000,
  stockAppreciation: 0,
  vesting: [10, 10, 40, 40],
  signon: [100_000, 0, 0, 0],
  refresh: [0, 10_000, 20_000, 30_000],
  otherCash: [5_000, 0, 0, 0],
  ...overrides
});

const config = (overrides = {}) => ({
  baseMin: 180_000,
  baseMax: 200_000,
  baseStep: 10_000,
  equityMin: 600_000,
  equityMax: 700_000,
  equityStep: 100_000,
  signonMin: 50_000,
  signonMax: 100_000,
  signonStep: 50_000,
  tolerance: 0.05,
  metric: "year1",
  ...overrides
});

describe("vestingTotal", () => {
  it("adds all four vesting shares", () => {
    expect(vestingTotal([10, 10, 40, 40])).toBe(100);
  });

  it.each([
    [[25, 25], "exactly 4"],
    [[25, 25, 25, -1], "non-negative"],
    [[25, 25, 25, Number.NaN], "finite"]
  ])("rejects invalid schedules", (vesting, message) => {
    expect(() => vestingTotal(vesting)).toThrow(message);
  });
});

describe("vestingYearCount", () => {
  it("uses the last year with a positive vest share", () => {
    expect(vestingYearCount([25, 25, 25, 25])).toBe(4);
    expect(vestingYearCount([10, 10, 40, 40])).toBe(4);
    expect(vestingYearCount([20, 20, 20, 0])).toBe(3);
    expect(vestingYearCount([0, 0, 0, 0])).toBe(YEAR_COUNT);
  });
});

describe("calculateCompensationYears", () => {
  it("calculates every component with compound salary growth", () => {
    const years = calculateCompensationYears(input({ vesting: [25, 25, 25, 25] }));

    expect(years).toHaveLength(4);
    expect(years[0]).toEqual({
      base: 200_000,
      bonus: 30_000,
      stock: 200_000,
      signon: 100_000,
      refresh: 0,
      otherCash: 5_000,
      appreciatedGrant: 800_000,
      total: 535_000
    });
    expect(years[1].base).toBeCloseTo(206_000);
    expect(years[1].bonus).toBeCloseTo(30_900);
    expect(years[1].total).toBeCloseTo(446_900);
    expect(years[3].refresh).toBe(30_000);
  });

  it("applies cliff vesting to Year 1 stock, not the full grant", () => {
    const years = calculateCompensationYears(input({
      base: 180_000,
      growth: 0,
      bonusRate: 32_000 / 180_000,
      stockGrant: 600_000,
      vesting: [10, 10, 40, 40],
      signon: [128_000, 0, 0, 0],
      refresh: [0, 0, 0, 0],
      otherCash: [0, 0, 0, 0]
    }));

    expect(years[0].stock).toBe(60_000);
    expect(years[0].total).toBe(400_000);
    expect(years[1].stock).toBe(60_000);
    expect(years[2].stock).toBe(240_000);
  });

  it("compounds YoY stock appreciation onto the grant before each vest", () => {
    const years = calculateCompensationYears(input({
      growth: 0,
      bonusRate: 0,
      stockGrant: 800_000,
      stockAppreciation: 0.02,
      vesting: [10, 10, 40, 40],
      signon: [0, 0, 0, 0],
      refresh: [0, 0, 0, 0],
      otherCash: [0, 0, 0, 0]
    }));

    expect(appreciatedEquityValue(800_000, 0.02, 0)).toBe(800_000);
    expect(appreciatedEquityValue(800_000, 0.02, 1)).toBe(816_000);
    expect(appreciatedEquityValue(800_000, 0.02, 2)).toBe(832_320);
    expect(appreciatedEquityValue(800_000, 0.02, 3)).toBe(848_966.4);

    expect(years[0].stock).toBe(80_000);
    expect(years[1].stock).toBe(81_600);
    expect(years[2].stock).toBe(332_928);
    expect(years[3].stock).toBe(339_586.56);
    expect(years.reduce((sum, year) => sum + year.stock, 0)).toBeCloseTo(834_114.56, 2);
  });

  it("matches zero-appreciation stock when YoY appreciation is 0", () => {
    const flat = calculateCompensationYears(input({
      stockAppreciation: 0,
      vesting: [25, 25, 25, 25]
    }));
    const omitted = calculateCompensationYears(input({
      vesting: [25, 25, 25, 25]
    }));
    expect(flat.map((year) => year.stock)).toEqual(omitted.map((year) => year.stock));
    expect(flat.reduce((sum, year) => sum + year.stock, 0)).toBe(800_000);
  });

  it("keeps typical yearly pay quotes at grant FMV without appreciation", () => {
    const source = input({
      growth: 0,
      bonusRate: 0.15,
      stockAppreciation: 0.1,
      vesting: [25, 25, 25, 25],
      signon: [100_000, 0, 0, 0]
    });
    expect(scenarioMetricValue(source, 200_000, 800_000, 100_000, "annualized"))
      .toBe(200_000 + 30_000 + 200_000);
    expect(scenarioMetricValue(source, 200_000, 800_000, 100_000, "year1"))
      .toBe(200_000 + 30_000 + 200_000 + 100_000 + 5_000);
  });

  it("rejects invalid appreciation helpers", () => {
    expect(() => appreciatedEquityValue(-1, 0, 0)).toThrow("grant");
    expect(() => appreciatedEquityValue(1, -0.1, 0)).toThrow("appreciationRate");
    expect(() => appreciatedEquityValue(1, 0, -1)).toThrow("yearIndex");
    expect(() => appreciatedEquityValue(1, 0, 1.5)).toThrow("yearIndex");
    expect(() => calculateCompensationYears(input({ stockAppreciation: -1 }))).toThrow("stockAppreciation");
  });

  it("applies scenario overrides only where intended", () => {
    const source = input();
    const snapshot = structuredClone(source);
    const years = calculateCompensationYears(source, {
      base: 250_000,
      equity: 1_000_000,
      signon: 150_000
    });

    expect(years[0].base).toBe(250_000);
    expect(years[0].stock).toBe(100_000);
    expect(years[0].signon).toBe(150_000);
    expect(years[1].signon).toBe(source.signon[1]);
    expect(source).toEqual(snapshot);
  });

  it.each([
    [{ base: -1 }, "base"],
    [{ growth: Number.POSITIVE_INFINITY }, "growth"],
    [{ bonusRate: Number.NaN }, "bonusRate"],
    [{ stockGrant: -1 }, "stockGrant"],
    [{ signon: [0] }, "signon"],
    [{ refresh: [0, 0, 0, -1] }, "refresh"],
    [{ otherCash: null }, "otherCash"]
  ])("rejects malformed input: %s", (override, message) => {
    expect(() => calculateCompensationYears(input(override))).toThrow(message);
  });

  it("rejects malformed override values", () => {
    expect(() => calculateCompensationYears(input(), { base: -1 })).toThrow("startingBase");
    expect(() => calculateCompensationYears(input(), { equity: -1 })).toThrow("equityGrant");
    expect(() => calculateCompensationYears(input(), { signon: -1 })).toThrow("firstYearSigningBonus");
  });
});

describe("summarizeCompensation", () => {
  it("returns four-year totals, averages, and target gap", () => {
    const years = [
      { total: 100 },
      { total: 200 },
      { total: 300 },
      { total: 400 }
    ];
    expect(summarizeCompensation(years, 350)).toMatchObject({
      total: 1_000,
      average: 250,
      targetTotal: 1_400,
      targetGap: 400,
      fiveYearTotal: 1_000,
      fourYearTotal: 1_000,
      fiveYearAverage: 250,
      fourYearAverage: 250,
      fiveYearTarget: 1_400,
      fiveYearTargetGap: 400
    });
  });

  it("rejects invalid years and targets", () => {
    expect(() => summarizeCompensation([], 0)).toThrow("exactly 4");
    expect(() => summarizeCompensation(Array(4).fill({ total: -1 }), 0)).toThrow("years[0].total");
    expect(() => summarizeCompensation(Array(4).fill({ total: 1 }), -1)).toThrow("annualTarget");
  });
});

describe("compareToTarget", () => {
  it.each([
    [89, 100, 0.1, "below"],
    [90, 100, 0.1, "within"],
    [100, 100, 0.1, "within"],
    [110, 100, 0.1, "within"],
    [111, 100, 0.1, "above"]
  ])("classifies %s against %s ± %s", (value, target, tolerance, status) => {
    expect(compareToTarget(value, target, tolerance)).toMatchObject({
      lower: 90,
      upper: 110,
      status,
      difference: value - target
    });
  });

  it("rejects invalid tolerances and values", () => {
    expect(() => compareToTarget(-1, 100)).toThrow("value");
    expect(() => compareToTarget(1, -1)).toThrow("target");
    expect(() => compareToTarget(1, 1, -1)).toThrow("tolerance");
    expect(() => compareToTarget(1, 1, 1.01)).toThrow("must not exceed 1");
  });
});

describe("buildSteppedValues", () => {
  it("builds aligned ranges inclusively", () => {
    expect(buildSteppedValues(100, 200, 50)).toEqual([100, 150, 200]);
  });

  it("always includes a non-aligned maximum", () => {
    expect(buildSteppedValues(100, 220, 50)).toEqual([100, 150, 200, 220]);
  });

  it("supports a single-value range", () => {
    expect(buildSteppedValues(100, 100, 50)).toEqual([100]);
  });

  it("rejects invalid range definitions", () => {
    expect(() => buildSteppedValues(2, 1, 1)).toThrow("max");
    expect(() => buildSteppedValues(0, 1, 0)).toThrow("greater than zero");
    expect(() => buildSteppedValues(-1, 1, 1)).toThrow("min");
    expect(() => buildSteppedValues(0, DEFAULT_SCENARIO_LIMIT + 1, 1)).toThrow("too many values");
  });

  it("is monotonic, bounded, and includes both endpoints", () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1_000_000 }),
      fc.integer({ min: 0, max: 100_000 }),
      fc.integer({ min: 1, max: 100_000 }),
      (min, distance, step) => {
        const max = min + distance;
        const values = buildSteppedValues(min, max, step);
        expect(values[0]).toBe(min);
        expect(values.at(-1)).toBe(max);
        expect(values.every((value) => value >= min && value <= max)).toBe(true);
        expect(values.every((value, index) => index === 0 || value > values[index - 1])).toBe(true);
      }
    ));
  });
});

describe("scenario metrics and generation", () => {
  it("calculates each supported comparison metric", () => {
    const source = input({ growth: 0, vesting: [25, 25, 25, 25] });
    const years = calculateCompensationYears(source, { base: 200_000, equity: 800_000, signon: 100_000 });

    expect(scenarioMetricValue(source, 200_000, 800_000, 100_000, "year1")).toBe(years[0].total);
    expect(scenarioMetricValue(source, 200_000, 800_000, 100_000, "fourYear"))
      .toBe(roundMoney(years.reduce((sum, year) => sum + year.total, 0) / 4));
    expect(scenarioMetricValue(source, 200_000, 800_000, 100_000, "annualized"))
      .toBe(200_000 + 30_000 + 200_000);
    expect(() => scenarioMetricValue(source, 1, 1, 1, "fiveYear")).toThrow("Unsupported metric");
    expect(() => scenarioMetricValue(source, 1, 1, 1, "median")).toThrow("Unsupported metric");
  });

  it("uses Levels-style annualized TC and ignores signing bonus", () => {
    const source = input({
      growth: 0,
      bonusRate: 32_000 / 180_000,
      vesting: [10, 10, 40, 40],
      signon: [128_000, 50_000, 0, 0],
      refresh: [0, 25_000, 0, 0],
      otherCash: [5_000, 0, 0, 0]
    });

    expect(scenarioMetricValue(source, 180_000, 600_000, 128_000, "annualized")).toBe(362_000);
    expect(scenarioMetricValue(source, 180_000, 600_000, 128_000, "year1")).toBe(405_000);
  });

  it("reports carry-in that affects multi-year averages", () => {
    expect(scenarioCarryIn(input())).toEqual({
      laterSignon: 0,
      refreshTotal: 60_000,
      otherCashTotal: 5_000
    });
  });

  it("validates grids and computes the exact inclusive combination count", () => {
    expect(validateScenarioConfig(config())).toEqual({
      valid: true,
      errors: [],
      combinationCount: 12
    });

    const invalid = validateScenarioConfig(config({
      baseMin: 10,
      baseMax: 0,
      equityStep: 0,
      metric: "median",
      tolerance: 2
    }));
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveLength(4);
    expect(invalid.combinationCount).toBe(0);
  });

  it("enforces the configured scenario limit", () => {
    const result = validateScenarioConfig(config(), 10);
    expect(result.valid).toBe(false);
    expect(result.combinationCount).toBe(12);
    expect(result.errors[0]).toContain("limit is 10");
  });

  it("generates every combination with correct values and statuses", () => {
    const scenarios = generateScenarios(input({ vesting: [25, 25, 25, 25] }), config());
    expect(scenarios).toHaveLength(12);
    expect(scenarios[0]).toMatchObject({
      base: 180_000,
      equity: 600_000,
      signon: 50_000,
      year1Equity: 150_000,
      annualizedEquity: 150_000
    });
    scenarios.forEach((scenario) => {
      expect(scenario.total).toBe(scenarioMetricValue(
        input({ vesting: [25, 25, 25, 25] }),
        scenario.base,
        scenario.equity,
        scenario.signon,
        "year1"
      ));
      expect(["below", "within", "above"]).toContain(scenario.status);
      expect(scenario.difference).toBe(scenario.total - input().target);
    });
  });

  it("rejects invalid configurations and vesting totals", () => {
    expect(() => generateScenarios(input(), config({ baseStep: 0 }))).toThrow("greater than zero");
    expect(() => generateScenarios(input({ vesting: [30, 30, 30, 30] }), config()))
      .toThrow("cannot exceed 100");
  });

  it("preserves monotonic Year 1 compensation as each primary lever increases", () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 500_000 }),
      fc.integer({ min: 0, max: 2_000_000 }),
      fc.integer({ min: 0, max: 500_000 }),
      fc.integer({ min: 1, max: 100_000 }),
      (base, equity, signon, increase) => {
        const source = input();
        const initial = scenarioMetricValue(source, base, equity, signon, "year1");
        expect(scenarioMetricValue(source, base + increase, equity, signon, "year1")).toBeGreaterThan(initial);
        expect(scenarioMetricValue(source, base, equity + increase, signon, "year1")).toBeGreaterThan(initial);
        expect(scenarioMetricValue(source, base, equity, signon + increase, "year1")).toBeGreaterThan(initial);
      }
    ));
  });
});

describe("scenario aggregation", () => {
  const scenarios = [
    { total: 100, base: 50, status: "below" },
    { total: 150, base: 70, status: "within" },
    { total: 200, base: 60, status: "above" },
    { total: 200, base: 80, status: "above" }
  ];

  it("finds numeric extents", () => {
    expect(scenarioExtent(scenarios, "total")).toEqual({ min: 100, max: 200 });
    expect(scenarioExtent(scenarios, "base")).toEqual({ min: 50, max: 80 });
  });

  it("builds histogram bins without losing scenarios or statuses", () => {
    const histogram = buildHistogramBins(scenarios, 2);
    expect(histogram).toMatchObject({ min: 100, max: 200, binWidth: 50, categoryKey: "status" });
    expect(histogram.bins).toHaveLength(2);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.total, 0)).toBe(scenarios.length);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.below, 0)).toBe(1);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.within, 0)).toBe(1);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.above, 0)).toBe(2);
  });

  it("builds composition histogram bins for equity, base, and cash mixes", () => {
    const mixed = [
      { total: 100, mix: "equity" },
      { total: 150, mix: "base" },
      { total: 200, mix: "cash" },
      { total: 200, mix: "equity" }
    ];
    const histogram = buildHistogramBins(mixed, 2, "mix");
    expect(histogram.categories).toEqual(["equity", "base", "cash"]);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.equity, 0)).toBe(2);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.base, 0)).toBe(1);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.cash, 0)).toBe(1);
  });

  it("uses one meaningful bin when all totals are equal", () => {
    const histogram = buildHistogramBins([
      { total: 100, status: "within" },
      { total: 100, status: "within" }
    ]);
    expect(histogram.bins).toHaveLength(1);
    expect(histogram.bins[0]).toMatchObject({ min: 100, max: 100, within: 2, total: 2 });
  });

  it("rejects malformed aggregation inputs", () => {
    expect(() => scenarioExtent([], "total")).toThrow("must not be empty");
    expect(() => scenarioExtent([{ total: -1 }], "total")).toThrow("scenario.total");
    expect(() => buildHistogramBins(scenarios, 0)).toThrow("positive integer");
    expect(() => buildHistogramBins([{ total: 1, status: "unknown" }])).toThrow("Unsupported scenario status");
    expect(() => buildHistogramBins([{ total: 1, mix: "unknown" }], 24, "mix")).toThrow("Unsupported scenario mix");
    expect(() => buildHistogramBins([{ total: 1, status: "within" }], 24, "driver")).toThrow("Unsupported histogram category");
  });
});

describe("classifyPackageMix", () => {
  it("uses Year 1 vested equity when matching first-year total", () => {
    const source = input({
      bonusRate: 0,
      growth: 0,
      stockAppreciation: 0,
      vesting: [10, 10, 40, 40],
      signon: [0, 0, 0, 0]
    });
    // 1.2M grant → Y1 vest 120k < 180k base → base-maxed for year1.
    expect(classifyPackageMix(source, 180_000, 1_200_000, 0, "year1")).toBe("base");
    // Larger grant → Y1 vest 250k > 180k base → equity-maxed for year1.
    expect(classifyPackageMix(source, 180_000, 2_500_000, 0, "year1")).toBe("equity");
    // Signing dominates Year 1 cash.
    expect(classifyPackageMix(source, 180_000, 800_000, 300_000, "year1")).toBe("cash");
  });

  it("uses evenly annualized equity when matching typical yearly pay", () => {
    const source = input({
      bonusRate: 0,
      growth: 0,
      vesting: [10, 10, 40, 40],
      signon: [0, 0, 0, 0]
    });
    // 1.2M / 4 = 300k > 180k base → equity for annualized, even with a back-loaded vest.
    expect(classifyPackageMix(source, 180_000, 1_200_000, 0, "annualized")).toBe("equity");
    expect(classifyPackageMix(source, 300_000, 200_000, 0, "annualized")).toBe("base");
    expect(classifyPackageMix(source, 180_000, 200_000, 250_000, "annualized")).toBe("cash");
  });

  it("weights uneven vesting across the 4-year average", () => {
    const source = input({
      bonusRate: 0,
      growth: 0,
      stockAppreciation: 0,
      vesting: [10, 10, 40, 40],
      signon: [0, 0, 0, 0]
    });
    // Average stock = grant/4 when appreciation is 0 and vest totals 100%.
    expect(classifyPackageMix(source, 180_000, 1_200_000, 0, "fourYear")).toBe("equity");
    // Front-loaded vest still averages the same with 0 appreciation, but later-year
    // appreciation can tip equity ahead of a near-tie base.
    const appreciated = input({
      bonusRate: 0,
      growth: 0,
      stockAppreciation: 0.2,
      vesting: [10, 10, 40, 40],
      signon: [0, 0, 0, 0]
    });
    expect(classifyPackageMix(appreciated, 250_000, 800_000, 0, "fourYear")).toBe("equity");
    expect(classifyPackageMix(source, 250_000, 800_000, 0, "fourYear")).toBe("base");
  });

  it("rejects unsupported metrics", () => {
    expect(() => classifyPackageMix(input(), 1, 1, 1, "median")).toThrow("Unsupported metric");
  });
});
describe("calculation invariants", () => {
  it("always totals the displayed components exactly", () => {
    fc.assert(fc.property(
      fc.record({
        base: fc.integer({ min: 0, max: 1_000_000 }),
        growth: fc.double({ min: 0, max: 0.3, noNaN: true }),
        bonusRate: fc.double({ min: 0, max: 1, noNaN: true }),
        stockGrant: fc.integer({ min: 0, max: 5_000_000 }),
        signon: fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 4, maxLength: 4 }),
        refresh: fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 4, maxLength: 4 }),
        otherCash: fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 4, maxLength: 4 })
      }),
      (generated) => {
        const source = input({
          ...generated,
          vesting: [25, 25, 25, 25]
        });
        calculateCompensationYears(source).forEach((year) => {
          expect(year.total).toBeCloseTo(
            year.base + year.bonus + year.stock + year.signon + year.refresh + year.otherCash,
            2
          );
          expect(year.total).toBeGreaterThanOrEqual(0);
        });
      }
    ), { numRuns: 200 });
  });

  it("preserves the equity grant when appreciation is zero and vesting totals 100%", () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 5_000_000 }),
      fc.array(fc.integer({ min: 0, max: 33 }), { minLength: 3, maxLength: 3 }),
      (grant, shares) => {
        const sum = shares.reduce((total, value) => total + value, 0);
        const vesting = [...shares, 100 - sum];
        const years = calculateCompensationYears(input({
          stockGrant: grant,
          stockAppreciation: 0,
          vesting
        }));
        expect(years.reduce((total, year) => total + year.stock, 0)).toBeCloseTo(grant, 2);
      }
    ));
  });

  it("increases later-year stock when appreciation is positive", () => {
    fc.assert(fc.property(
      fc.integer({ min: 1_000, max: 2_000_000 }),
      fc.double({ min: 0.001, max: 0.25, noNaN: true }),
      (grant, rate) => {
        const flat = calculateCompensationYears(input({
          stockGrant: grant,
          stockAppreciation: 0,
          vesting: [25, 25, 25, 25],
          growth: 0,
          bonusRate: 0,
          signon: [0, 0, 0, 0],
          refresh: [0, 0, 0, 0],
          otherCash: [0, 0, 0, 0]
        }));
        const grown = calculateCompensationYears(input({
          stockGrant: grant,
          stockAppreciation: rate,
          vesting: [25, 25, 25, 25],
          growth: 0,
          bonusRate: 0,
          signon: [0, 0, 0, 0],
          refresh: [0, 0, 0, 0],
          otherCash: [0, 0, 0, 0]
        }));
        expect(grown[0].stock).toBeCloseTo(flat[0].stock, 2);
        expect(grown[3].stock).toBeGreaterThan(flat[3].stock);
        expect(grown.reduce((sum, year) => sum + year.stock, 0))
          .toBeGreaterThan(flat.reduce((sum, year) => sum + year.stock, 0));
      }
    ), { numRuns: 50 });
  });
});
