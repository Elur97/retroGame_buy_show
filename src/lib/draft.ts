import { normalizeFilters, type Filters } from "./filter";

/** Filter form state: numeric fields stay strings while typing so partial
 *  input ("199") is representable and validated on search. */
export interface DraftFilters extends Omit<Filters, "yearFrom" | "yearTo" | "priceMin" | "priceMax"> {
  yearFrom: string;
  yearTo: string;
  priceMin: string;
  priceMax: string;
}

export const toDraft = (filters: Filters): DraftFilters => ({
  ...filters,
  yearFrom: filters.yearFrom?.toString() ?? "",
  yearTo: filters.yearTo?.toString() ?? "",
  priceMin: filters.priceMin?.toString() ?? "",
  priceMax: filters.priceMax?.toString() ?? "",
});

/** Digits only, capped length: 発売年 is 4 digits, price is 8 digits.
 *  Full-width digits from a Japanese IME are folded to half-width first,
 *  so "１９９５" is accepted instead of silently vanishing. */
export const digitsOnly = (value: string, maxLength: number) =>
  value
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[^0-9]/g, "")
    .slice(0, maxLength);

export function draftToFilters(draft: DraftFilters): { filters: Filters } | { error: string } {
  for (const [label, value] of [["発売年（から）", draft.yearFrom], ["発売年（まで）", draft.yearTo]] as const) {
    if (value !== "" && value.length !== 4) {
      return { error: `${label}は4桁の年で入力してください（例: 1995）` };
    }
  }
  const num = (value: string) => (value === "" ? null : Number(value));
  return {
    filters: normalizeFilters({
      ...draft,
      yearFrom: num(draft.yearFrom),
      yearTo: num(draft.yearTo),
      priceMin: num(draft.priceMin),
      priceMax: num(draft.priceMax),
    }),
  };
}
