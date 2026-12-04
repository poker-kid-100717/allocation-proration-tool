export interface InvestorRequest {
  name: string;
  requested_amount: number;
  average_amount: number;
}

export interface ProrationInput {
  allocation_amount: number;
  investor_amounts: InvestorRequest[];
}

export type ProrationResult = Record<string, number>;

/**
 * Distributes `allocation_amount` across investors in proportion to their
 * historical average investment, never giving anyone more than they requested.
 *
 * Whenever a proportional share would exceed an investor's request, that
 * investor is capped and the surplus is redistributed across the remaining
 * investors, again by historical average. This repeats until no share
 * exceeds a request, so the whole allocation is used whenever demand allows.
 */
export function prorate({ allocation_amount, investor_amounts }: ProrationInput): ProrationResult {
  // Null prototype: investor names are data, so "__proto__" must be an
  // ordinary key rather than the inherited prototype setter.
  const result: ProrationResult = Object.create(null);
  for (const inv of investor_amounts) result[inv.name] = 0;

  const totalRequested = investor_amounts.reduce((sum, inv) => sum + inv.requested_amount, 0);
  if (totalRequested <= allocation_amount) {
    for (const inv of investor_amounts) result[inv.name] = inv.requested_amount;
    return result;
  }

  let remaining = allocation_amount;
  let eligible = investor_amounts.filter((inv) => inv.requested_amount > 0);

  while (eligible.length > 0 && remaining > 0) {
    const totalAverage = eligible.reduce((sum, inv) => sum + inv.average_amount, 0);
    // Investors with no history still get a fair share when nobody has history.
    const weight = (inv: InvestorRequest) =>
      totalAverage > 0 ? inv.average_amount / totalAverage : 1 / eligible.length;

    const capped = eligible.filter((inv) => remaining * weight(inv) >= inv.requested_amount);

    if (capped.length === 0) {
      for (const inv of eligible) result[inv.name] = remaining * weight(inv);
      return result;
    }

    for (const inv of capped) {
      result[inv.name] = inv.requested_amount;
      remaining -= inv.requested_amount;
    }
    eligible = eligible.filter((inv) => !capped.includes(inv));
  }

  return result;
}

export type ValidationResult =
  | { ok: true; value: ProrationInput }
  | { ok: false; error: string };

/** Bounds keep sums far from overflow and the per-request work small. */
export const MAX_INVESTORS = 1000;
export const MAX_AMOUNT = 1e12;

const isNonNegativeNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_AMOUNT;

export function validateInput(body: unknown): ValidationResult {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  const { allocation_amount, investor_amounts } = body as Record<string, unknown>;

  if (!isNonNegativeNumber(allocation_amount)) {
    return { ok: false, error: "allocation_amount must be a number from 0 to 1 trillion." };
  }
  if (!Array.isArray(investor_amounts) || investor_amounts.length === 0) {
    return { ok: false, error: "investor_amounts must be a non-empty array." };
  }
  if (investor_amounts.length > MAX_INVESTORS) {
    return { ok: false, error: `investor_amounts may contain at most ${MAX_INVESTORS} investors.` };
  }

  const names = new Set<string>();
  for (const [i, inv] of investor_amounts.entries()) {
    const { name, requested_amount, average_amount } = (inv ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || name.trim() === "") {
      return { ok: false, error: `investor_amounts[${i}].name must be a non-empty string.` };
    }
    if (names.has(name)) {
      return { ok: false, error: `Duplicate investor name "${name}".` };
    }
    names.add(name);
    if (!isNonNegativeNumber(requested_amount)) {
      return { ok: false, error: `investor_amounts[${i}].requested_amount must be a number from 0 to 1 trillion.` };
    }
    if (!isNonNegativeNumber(average_amount)) {
      return { ok: false, error: `investor_amounts[${i}].average_amount must be a number from 0 to 1 trillion.` };
    }
  }

  return { ok: true, value: { allocation_amount, investor_amounts: investor_amounts as InvestorRequest[] } };
}

/** One pass of the capping loop, for showing a reviewer how the result was reached. */
export interface ProrationRound {
  round: number;
  /** allocation still to distribute at the start of the round */
  remaining: number;
  totalAverage: number;
  shares: {
    name: string;
    average: number;
    requested: number;
    /** fraction of `remaining` this investor is entitled to this round */
    weight: number;
    share: number;
    capped: boolean;
  }[];
}

export interface ProrationExplanation {
  /** true when total requests fit, so everyone simply gets their request */
  fullyFunded: boolean;
  rounds: ProrationRound[];
  result: ProrationResult;
}

/**
 * Same algorithm as `prorate`, recording each round. `explainProration(x).result` always equals `prorate(x)`
 * (a test enforces this), so the explanation can never disagree with the numbers it explains.
 */
export function explainProration({ allocation_amount, investor_amounts }: ProrationInput): ProrationExplanation {
  const result: ProrationResult = Object.create(null);
  for (const inv of investor_amounts) result[inv.name] = 0;
  const rounds: ProrationRound[] = [];

  const totalRequested = investor_amounts.reduce((sum, inv) => sum + inv.requested_amount, 0);
  if (totalRequested <= allocation_amount) {
    for (const inv of investor_amounts) result[inv.name] = inv.requested_amount;
    return { fullyFunded: true, rounds, result };
  }

  let remaining = allocation_amount;
  let eligible = investor_amounts.filter((inv) => inv.requested_amount > 0);

  while (eligible.length > 0 && remaining > 0) {
    const totalAverage = eligible.reduce((sum, inv) => sum + inv.average_amount, 0);
    const weight = (inv: InvestorRequest) =>
      totalAverage > 0 ? inv.average_amount / totalAverage : 1 / eligible.length;
    const capped = eligible.filter((inv) => remaining * weight(inv) >= inv.requested_amount);
    rounds.push({
      round: rounds.length + 1,
      remaining,
      totalAverage,
      shares: eligible.map((inv) => ({
        name: inv.name,
        average: inv.average_amount,
        requested: inv.requested_amount,
        weight: weight(inv),
        share: remaining * weight(inv),
        capped: capped.includes(inv),
      })),
    });

    if (capped.length === 0) {
      for (const inv of eligible) result[inv.name] = remaining * weight(inv);
      return { fullyFunded: false, rounds, result };
    }
    for (const inv of capped) {
      result[inv.name] = inv.requested_amount;
      remaining -= inv.requested_amount;
    }
    eligible = eligible.filter((inv) => !capped.includes(inv));
  }
  return { fullyFunded: false, rounds, result };
}
