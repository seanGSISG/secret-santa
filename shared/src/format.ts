/**
 * Formats a budget stored in minor currency units (`5000, "USD"` -> `"$50"`, `5050, "USD"` ->
 * `"$50.50"`). Falls back to `<amount> <currency>` if the code is not a known ISO currency.
 * `locale` is the locale of `Intl` (`"de-DE"`: `"50 €"`). The web app and the invite mail show
 * the same text.
 */
export function formatBudget(budgetMinor: number, currency: string, locale = "en-US"): string {
  const amount = budgetMinor / 100;
  const fractionDigits = budgetMinor % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amount);
  } catch {
    return `${amount.toFixed(fractionDigits)} ${currency}`;
  }
}
