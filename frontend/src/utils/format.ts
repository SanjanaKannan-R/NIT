export function formatINR(paise: number | null | undefined): string {
  const val = paise ?? 0;
  const sign = val < 0 ? "-" : "";
  const absRupees = Math.abs(val) / 100;
  return `${sign}₹${absRupees.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatQty(qty: string | number | null | undefined): string {
  if (qty === null || qty === undefined) return "-";
  const num = typeof qty === "number" ? qty : parseFloat(qty);
  if (Number.isNaN(num)) return String(qty);
  return Number.isInteger(num) ? num.toLocaleString("en-IN") : num.toFixed(2).replace(/\.?0+$/, "");
}

export function rupeesInputToPaise(val: string | number): number {
  const num = typeof val === "number" ? val : parseFloat(val);
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}
