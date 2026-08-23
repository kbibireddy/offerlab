export const YEAR_COUNT = 4;
export const DEFAULT_SCENARIO_LIMIT = 100_000;

const METRICS = new Set(["year1", "fourYear", "annualized"]);

function requireFiniteNonNegative(name, value) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite, non-negative number.`);
  }
}

function requireYearValues(name, values) {
  if (!Array.isArray(values) || values.length !== YEAR_COUNT) {
    throw new RangeError(`${name} must contain exactly ${YEAR_COUNT} values.`);
  }
  values.forEach((value, index) => requireFiniteNonNegative(`${name}[${index}]`, value));
}

export function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function vestingTotal(vesting) {
  requireYearValues("vesting", vesting);
  return vesting.reduce((sum, value) => sum + value, 0);
}

export function vestingYearCount(vesting) {
  requireYearValues("vesting", vesting);
  let lastPositiveIndex = -1;
  vesting.forEach((value, index) => {
    if (value > 0) lastPositiveIndex = index;
  });
  return lastPositiveIndex >= 0 ? lastPositiveIndex + 1 : YEAR_COUNT;
}

export function appreciatedEquityValue(grant, appreciationRate, yearIndex) {
  requireFiniteNonNegative("grant", grant);
  requireFiniteNonNegative("appreciationRate", appreciationRate);
  if (!Number.isInteger(yearIndex) || yearIndex < 0) {
    throw new RangeError("yearIndex must be a non-negative integer.");
  }
  // Year 1 (index 0) uses grant-date value; each later year compounds one more full year.
  return roundMoney(grant * Math.pow(1 + appreciationRate, yearIndex));
}

export function calculateCompensationYears(input, overrides = {}) {
  requireFiniteNonNegative("base", input.base);
  requireFiniteNonNegative("growth", input.growth);
  requireFiniteNonNegative("bonusRate", input.bonusRate);
  requireFiniteNonNegative("stockGrant", input.stockGrant);
  requireFiniteNonNegative("stockAppreciation", input.stockAppreciation ?? 0);
  requireYearValues("vesting", input.vesting);
  requireYearValues("signon", input.signon);
  requireYearValues("refresh", input.refresh);
  requireYearValues("otherCash", input.otherCash);

  const startingBase = overrides.base ?? input.base;
  const equityGrant = overrides.equity ?? input.stockGrant;
  const firstYearSigningBonus = overrides.signon;
  const appreciationRate = input.stockAppreciation ?? 0;
  requireFiniteNonNegative("startingBase", startingBase);
  requireFiniteNonNegative("equityGrant", equityGrant);
  if (firstYearSigningBonus !== undefined) {
    requireFiniteNonNegative("firstYearSigningBonus", firstYearSigningBonus);
  }

  return Array.from({ length: YEAR_COUNT }, (_, index) => {
    const base = roundMoney(startingBase * Math.pow(1 + input.growth, index));
    const bonus = roundMoney(base * input.bonusRate);
    const appreciatedGrant = appreciatedEquityValue(equityGrant, appreciationRate, index);
    const stock = roundMoney(appreciatedGrant * (input.vesting[index] / 100));
    const signon = index === 0 && firstYearSigningBonus !== undefined
      ? firstYearSigningBonus
      : input.signon[index];
    const refresh = input.refresh[index];
    const otherCash = input.otherCash[index];
    return {
      base,
      bonus,
      stock,
      signon,
      refresh,
      otherCash,
      appreciatedGrant,
      total: roundMoney(base + bonus + stock + signon + refresh + otherCash)
    };
  });
}

export function summarizeCompensation(years, annualTarget = 0) {
  if (!Array.isArray(years) || years.length !== YEAR_COUNT) {
    throw new RangeError(`years must contain exactly ${YEAR_COUNT} values.`);
  }
  requireFiniteNonNegative("annualTarget", annualTarget);
  years.forEach((year, index) => requireFiniteNonNegative(`years[${index}].total`, year?.total));

  const total = roundMoney(years.reduce((sum, year) => sum + year.total, 0));
  return {
    total,
    average: roundMoney(total / YEAR_COUNT),
    targetTotal: roundMoney(annualTarget * YEAR_COUNT),
    targetGap: roundMoney(annualTarget * YEAR_COUNT - total),
    // Compatibility aliases used by the UI.
    fiveYearTotal: total,
    fourYearTotal: total,
    fiveYearAverage: roundMoney(total / YEAR_COUNT),
    fourYearAverage: roundMoney(total / YEAR_COUNT),
    fiveYearTarget: roundMoney(annualTarget * YEAR_COUNT),
    fiveYearTargetGap: roundMoney(annualTarget * YEAR_COUNT - total)
  };
}

export function compareToTarget(value, target, tolerance = 0) {
  requireFiniteNonNegative("value", value);
  requireFiniteNonNegative("target", target);
  requireFiniteNonNegative("tolerance", tolerance);
  if (tolerance > 1) throw new RangeError("tolerance must not exceed 1.");

  const margin = target * tolerance;
  const lower = roundMoney(target - margin);
  const upper = roundMoney(target + margin);
  return {
    lower,
    upper,
    status: value < lower ? "below" : value > upper ? "above" : "within",
    difference: roundMoney(value - target)
  };
}

export function buildSteppedValues(min, max, step) {
  requireFiniteNonNegative("min", min);
  requireFiniteNonNegative("max", max);
  requireFiniteNonNegative("step", step);
  if (max < min) throw new RangeError("max must be greater than or equal to min.");
  if (step === 0) throw new RangeError("step must be greater than zero.");

  const count = Math.floor((max - min) / step) + 1;
  if (count > DEFAULT_SCENARIO_LIMIT) {
    throw new RangeError("Step produces too many values.");
  }

  const values = Array.from({ length: count }, (_, index) => roundMoney(min + index * step));
  if (values.length === 0 || values.at(-1) < max) values.push(max);
  if (values.length >= 2 && values.at(-1) === values.at(-2)) values.pop();
  return values;
}

export function scenarioCarryIn(input) {
  requireYearValues("signon", input.signon);
  requireYearValues("refresh", input.refresh);
  requireYearValues("otherCash", input.otherCash);
  return {
    laterSignon: roundMoney(input.signon.slice(1).reduce((sum, value) => sum + value, 0)),
    refreshTotal: roundMoney(input.refresh.reduce((sum, value) => sum + value, 0)),
    otherCashTotal: roundMoney(input.otherCash.reduce((sum, value) => sum + value, 0))
  };
}

export function scenarioMetricValue(input, base, equity, signon, metric) {
  if (!METRICS.has(metric)) throw new RangeError(`Unsupported metric: ${metric}.`);
  const years = calculateCompensationYears(input, { base, equity, signon });
  const totals = years.map((year) => year.total);

  if (metric === "fourYear") {
    return roundMoney(totals.reduce((sum, value) => sum + value, 0) / YEAR_COUNT);
  }
  if (metric === "annualized") {
    // Levels-style quote at grant FMV: ignores YoY stock appreciation.
    const y1 = years[0];
    const annualEquity = equity / vestingYearCount(input.vesting);
    return roundMoney(y1.base + y1.bonus + annualEquity);
  }
  return totals[0];
}

export function validateScenarioConfig(config, limit = DEFAULT_SCENARIO_LIMIT) {
  requireFiniteNonNegative("limit", limit);
  const errors = [];
  const dimensions = [
    ["base", config.baseMin, config.baseMax, config.baseStep],
    ["equity", config.equityMin, config.equityMax, config.equityStep],
    ["signing bonus", config.signonMin, config.signonMax, config.signonStep]
  ];

  let combinationCount = 1;
  let failedDimension = false;
  dimensions.forEach(([name, min, max, step]) => {
    try {
      combinationCount *= buildSteppedValues(min, max, step).length;
    } catch (error) {
      failedDimension = true;
      errors.push(`${name}: ${error.message}`);
    }
  });
  if (!METRICS.has(config.metric)) errors.push(`Unsupported metric: ${config.metric}.`);
  if (!Number.isFinite(config.tolerance) || config.tolerance < 0 || config.tolerance > 1) {
    errors.push("Tolerance must be between 0 and 1.");
  }
  if (!failedDimension && combinationCount > limit) {
    errors.push(`This range creates ${combinationCount.toLocaleString()} combinations; the limit is ${limit.toLocaleString()}.`);
  }
  return { valid: errors.length === 0, errors, combinationCount: failedDimension ? 0 : combinationCount };
}

export function classifyPackageMix(input, base, equity, signon, metric = "annualized") {
  if (!METRICS.has(metric)) throw new RangeError(`Unsupported metric: ${metric}.`);
  requireFiniteNonNegative("base", base);
  requireFiniteNonNegative("equity", equity);
  requireFiniteNonNegative("signon", signon);

  const years = calculateCompensationYears(input, { base, equity, signon });
  let equityPart;
  let basePart;
  let cashPart;

  if (metric === "year1") {
    // First-year total: Year 1 vested equity uses the uneven vesting share.
    equityPart = years[0].stock;
    basePart = years[0].base;
    cashPart = years[0].signon;
  } else if (metric === "fourYear") {
    // 4-year average: sum actual vested stock (schedule + appreciation), base, and signing.
    equityPart = roundMoney(years.reduce((sum, year) => sum + year.stock, 0) / YEAR_COUNT);
    basePart = roundMoney(years.reduce((sum, year) => sum + year.base, 0) / YEAR_COUNT);
    cashPart = roundMoney(years.reduce((sum, year) => sum + year.signon, 0) / YEAR_COUNT);
  } else {
    // Typical yearly pay matches the metric: evenly annualized grant equity, Y1 base, Y1 signing.
    equityPart = roundMoney(equity / vestingYearCount(input.vesting));
    basePart = years[0].base;
    cashPart = years[0].signon;
  }

  if (equityPart >= basePart && equityPart >= cashPart) return "equity";
  if (basePart >= equityPart && basePart >= cashPart) return "base";
  return "cash";
}

export function generateScenarios(input, config, limit = DEFAULT_SCENARIO_LIMIT) {
  const validation = validateScenarioConfig(config, limit);
  if (!validation.valid) throw new RangeError(validation.errors.join(" "));
  if (vestingTotal(input.vesting) > 100) {
    throw new RangeError("The vesting schedule cannot exceed 100%.");
  }

  const bases = buildSteppedValues(config.baseMin, config.baseMax, config.baseStep);
  const equities = buildSteppedValues(config.equityMin, config.equityMax, config.equityStep);
  const signons = buildSteppedValues(config.signonMin, config.signonMax, config.signonStep);
  const carryIn = scenarioCarryIn(input);
  const vestYears = vestingYearCount(input.vesting);
  const scenarios = [];

  for (const base of bases) {
    for (const equity of equities) {
      for (const signon of signons) {
        const total = scenarioMetricValue(input, base, equity, signon, config.metric);
        const comparison = compareToTarget(total, input.target, config.tolerance);
        scenarios.push({
          base,
          equity,
          signon,
          total,
          year1Equity: roundMoney(equity * (input.vesting[0] / 100)),
          annualizedEquity: roundMoney(equity / vestYears),
          mix: classifyPackageMix(input, base, equity, signon, config.metric),
          status: comparison.status,
          difference: comparison.difference,
          carryIn
        });
      }
    }
  }
  return scenarios;
}

export function scenarioExtent(scenarios, key) {
  if (!Array.isArray(scenarios) || scenarios.length === 0) {
    throw new RangeError("scenarios must not be empty.");
  }
  let min = Infinity;
  let max = -Infinity;
  scenarios.forEach((scenario) => {
    const value = scenario[key];
    requireFiniteNonNegative(`scenario.${key}`, value);
    min = Math.min(min, value);
    max = Math.max(max, value);
  });
  return { min, max };
}

export function buildHistogramBins(scenarios, requestedBinCount = 24, categoryKey = "status") {
  if (!Number.isInteger(requestedBinCount) || requestedBinCount < 1) {
    throw new RangeError("requestedBinCount must be a positive integer.");
  }
  const categories = categoryKey === "mix"
    ? ["equity", "base", "cash"]
    : ["below", "within", "above"];
  if (!["status", "mix"].includes(categoryKey)) {
    throw new RangeError(`Unsupported histogram category: ${categoryKey}.`);
  }
  const { min, max } = scenarioExtent(scenarios, "total");
  const binCount = max === min ? 1 : requestedBinCount;
  const binWidth = max === min ? 1 : (max - min) / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => {
    const bin = {
      index,
      min: min + index * binWidth,
      max: index === binCount - 1 ? max : min + (index + 1) * binWidth,
      total: 0
    };
    categories.forEach((category) => {
      bin[category] = 0;
    });
    return bin;
  });

  scenarios.forEach((scenario) => {
    const index = Math.min(binCount - 1, Math.floor((scenario.total - min) / binWidth));
    const category = scenario[categoryKey];
    if (!categories.includes(category)) {
      throw new RangeError(`Unsupported scenario ${categoryKey}: ${category}.`);
    }
    bins[index][category]++;
    bins[index].total++;
  });
  return { min, max, binWidth, bins, categories, categoryKey };
}
