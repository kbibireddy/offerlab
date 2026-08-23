const YEARLY_FIELDS = {
  vesting: "input.vesting",
  signon: "input.signon",
  refresh: "input.refresh",
  otherCash: "input.other-cash"
};

const EMPTY_YEARS = [0, 0, 0, 0];

function numericValue(element) {
  return Math.max(0, Number(element?.value) || 0);
}

function requiredElement(root, selector) {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`Missing calculator input: ${selector}`);
  return element;
}

export function readCompensationInputs(root = document) {
  const values = {
    currency: requiredElement(root, "#currency").value || "USD",
    base: numericValue(requiredElement(root, "#base")),
    growth: numericValue(requiredElement(root, "#growth")) / 100,
    bonusRate: numericValue(requiredElement(root, "#bonusRate")) / 100,
    target: numericValue(requiredElement(root, "#target")),
    stockGrant: numericValue(requiredElement(root, "#stockGrant")),
    stockAppreciation: numericValue(requiredElement(root, "#stockAppreciation")) / 100
  };

  Object.entries(YEARLY_FIELDS).forEach(([field, selector]) => {
    const nodes = [...root.querySelectorAll(selector)];
    values[field] = nodes.length ? nodes.map(numericValue) : [...EMPTY_YEARS];
  });
  return values;
}
