import { useEffect, useState, type FormEvent } from "react";
import { explainProration, prorate, validateInput, type ProrationExplanation, type ProrationInput, type ProrationResult } from "./lib/prorate";

const browserDemo = import.meta.env.MODE === "demo";

interface InvestorRow {
  id: number;
  name: string;
  requested: string;
  average: string;
}

let nextId = 0;
const row = (name = "", requested = "", average = ""): InvestorRow => ({ id: nextId++, name, requested, average });

const example = () => ({
  allocation: "100",
  investors: [row("Investor A", "100", "95"), row("Investor B", "2", "1"), row("Investor C", "1", "4")],
});

function toInput(allocation: string, investors: InvestorRow[]): ProrationInput {
  return {
    allocation_amount: Number(allocation),
    investor_amounts: investors.map((r) => ({
      name: r.name.trim(), requested_amount: Number(r.requested), average_amount: Number(r.average),
    })),
  };
}

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function App() {
  const [allocation, setAllocation] = useState("100");
  const [investors, setInvestors] = useState<InvestorRow[]>(() => example().investors);
  // Results keep the allocation they were computed for, so editing the form
  // afterwards never mislabels them.
  const [results, setResults] = useState<{ allocation: number; amounts: ProrationResult; explanation: ProrationExplanation } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const update = (id: number, field: keyof Omit<InvestorRow, "id">, value: string) =>
    setInvestors((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));

  const remove = (id: number) => setInvestors((rows) => rows.filter((r) => r.id !== id));

  const calculate = async (input: ProrationInput) => {
    setError(null);
    setLoading(true);
    try {
      const validated = validateInput(input);
      if (!validated.ok) throw new Error(validated.error);
      let amounts: ProrationResult;
      if (browserDemo) {
        amounts = prorate(validated.value);
      } else {
        const res = await fetch("/api/prorate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(validated.value),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
        amounts = data;
      }
      setResults({ allocation: validated.value.allocation_amount, amounts, explanation: explainProration(validated.value) });
    } catch (err) {
      setResults(null);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void calculate(toInput(allocation, investors));
  };

  const tryDemo = () => {
    const sample = example();
    setAllocation(sample.allocation);
    setInvestors(sample.investors);
    void calculate(toInput(sample.allocation, sample.investors));
  };

  // The public demo opens on the worked example, so a first-time visitor sees a result immediately.
  useEffect(() => {
    if (browserDemo) tryDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalAllocated = results ? Object.values(results.amounts).reduce((a, b) => a + b, 0) : 0;

  return (
    <main className="container">
      <header>
        <p className="eyebrow">ALLOCATION WORKSPACE · SOFTWARE DEMO</p>
        <h1>Allocation Proration</h1>
        <p className="lede">
          Split a limited investment allocation across investors in proportion to their historical average. No
          investor gets more than they asked for, and whatever a capped investor doesn't take is redistributed
          to the rest.
        </p>
        <div className="demo-banner">
          <div><strong>Explore a sample allocation</strong><p>Try three fictional investors and see how capped requests redistribute the remaining amount.</p></div>
          <button type="button" onClick={tryDemo} disabled={loading}>Try demo</button>
        </div>
        <p className="demo-note">{browserDemo ? "Calculations run locally in your browser; inputs are not sent to the application server." : "Use fictional data in this demo."} Illustrative results only, not a regulated financial or settlement system.</p>
      </header>

      <form onSubmit={handleSubmit} className="card">
        <label className="field">
          <span>Total available allocation</span>
          <input
            type="number"
            min="0"
            step="any"
            required
            value={allocation}
            onChange={(e) => setAllocation(e.target.value)}
          />
        </label>

        <table className="investors">
          <thead>
            <tr>
              <th>Investor</th>
              <th>Requested</th>
              <th>Historical average</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {investors.map((r) => (
              <tr key={r.id}>
                <td data-label="Investor">
                  <input required aria-label={`Investor ${r.id + 1} name`} placeholder="Name" value={r.name} onChange={(e) => update(r.id, "name", e.target.value)} />
                </td>
                <td data-label="Requested">
                  <input type="number" min="0" step="any" required aria-label={`${r.name || "Investor"} requested amount`} value={r.requested} onChange={(e) => update(r.id, "requested", e.target.value)} />
                </td>
                <td data-label="Historical average">
                  <input type="number" min="0" step="any" required aria-label={`${r.name || "Investor"} historical average`} value={r.average} onChange={(e) => update(r.id, "average", e.target.value)} />
                </td>
                <td>
                  <button type="button" className="ghost" onClick={() => remove(r.id)} disabled={investors.length === 1} aria-label={`Remove ${r.name || "investor"}`}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="actions">
          <button type="button" className="secondary" onClick={() => setInvestors((rows) => [...rows, row()])}>
            Add investor
          </button>
          <button type="submit" disabled={loading}>
            {loading ? "Calculating…" : "Prorate"}
          </button>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
      </form>

      {results && (
        <section className="card" aria-live="polite">
          <h2>Results</h2>
          <ul className="results">
            {Object.entries(results.amounts).map(([name, amount]) => (
              <li key={name}>
                <div className="result-row">
                  <span>{name}</span>
                  <strong>{currency.format(amount)}</strong>
                </div>
                <div className="bar">
                  <div style={{ width: `${totalAllocated ? (amount / totalAllocated) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="total">
            Allocated {currency.format(totalAllocated)} of {currency.format(results.allocation)}
          </p>
          <Explanation explanation={results.explanation} allocation={results.allocation} amounts={results.amounts} />
          <p className="demo-note">Displayed amounts are rounded for readability; the engine uses floating-point arithmetic and does not implement cent-exact settlement.</p>
        </section>
      )}

      <footer>
        <a href="https://github.com/poker-kid-100717/allocation-proration-tool">Source on GitHub</a>
      </footer>
    </main>
  );
}

const exact = (n: number) => (Number.isInteger(n) ? n.toString() : n.toFixed(6).replace(/0+$/, ""));
const pct = (n: number) => `${(n * 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** Shows each capping round and two ways to check the total. */
function Explanation({ explanation, allocation, amounts }: { explanation: ProrationExplanation; allocation: number; amounts: ProrationResult }) {
  const entries = Object.entries(amounts);
  const exactSum = entries.reduce((a, [, v]) => a + v, 0);
  const roundedCents = entries.reduce((a, [, v]) => a + Math.round(v * 100), 0);
  return (
    <div className="explain">
      <h3>How it was calculated</h3>
      {explanation.fullyFunded ? (
        <p>Total requests fit within the allocation, so every investor receives exactly what they requested.</p>
      ) : (
        <ol className="rounds">
          {explanation.rounds.map((r) => {
            const capped = r.shares.filter((s) => s.capped);
            return (
              <li key={r.round}>
                <p>
                  <strong>Round {r.round}:</strong> split {currency.format(r.remaining)} by historical average
                  (total {exact(r.totalAverage)}).
                </p>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Investor</th><th>Average</th><th>Weight</th><th>Share</th><th>Requested</th><th></th></tr></thead>
                    <tbody>
                      {r.shares.map((s) => (
                        <tr key={s.name} className={s.capped ? "capped" : ""}>
                          <td>{s.name}</td><td>{exact(s.average)}</td><td>{pct(s.weight)}</td>
                          <td>{exact(s.share)}</td><td>{exact(s.requested)}</td>
                          <td>{s.capped ? `Capped at ${exact(s.requested)}` : "Keeps share"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {capped.length > 0 ? (
                  <p className="note">
                    {capped.map((s) => s.name).join(", ")} would receive at least the amount requested, so{" "}
                    {capped.length === 1 ? "it is" : "they are"} capped at the request and the rest
                    ({currency.format(r.remaining - capped.reduce((a, s) => a + s.requested, 0))}) is split again.
                  </p>
                ) : (
                  <p className="note">No share exceeds its request, so these are the final amounts.</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <h3>Check the total</h3>
      <ul className="checks">
        <li>
          Exact amounts: {entries.map(([, v]) => exact(v)).join(" + ")} = <strong>{exact(exactSum)}</strong>
          {Math.abs(exactSum - Math.min(allocation, exactSum)) < 1e-9 && Math.abs(exactSum - allocation) < 1e-6 ? " (equals the allocation)" : ""}
        </li>
        <li>
          Rounded to cents: {entries.map(([, v]) => currency.format(Math.round(v * 100) / 100)).join(" + ")} ={" "}
          <strong>{currency.format(roundedCents / 100)}</strong>
          {roundedCents !== Math.round(allocation * 100) && Math.abs(exactSum - allocation) < 1e-6
            ? ` (rounding leaves ${currency.format(Math.abs(Math.round(allocation * 100) - roundedCents) / 100)} to assign by your own rule)`
            : ""}
        </li>
        <li>No investor receives more than requested.</li>
      </ul>
    </div>
  );
}
