export type Classification = string;
export type Institution = string;
export type ProductType = string;
export type Asset = string;

export type HoldingCurrency = "BRL" | "USD" | "GBP";
export type CountryCode = "BR" | "US" | "GB";

export interface AssetEntry {
  Date: string;
  Classification: string;
  Institution: string;
  ProductType: string;
  Asset: string;
  Value: number;
  /** Public bonds only: value "na curva" (bought rate kept to maturity). Null = same as Value. */
  ValueCurve?: number | null;
  /** Currency and country of the holding (reais and Brazil when absent). Value is always in reais. */
  Currency?: HoldingCurrency;
  Country?: CountryCode;
  /** Amount in the holding's own currency. Null for reais. */
  ValueLocal?: number | null;
  /** Database id (present once saved). */
  Id?: string;
}

export interface MovementEntry {
  Date: string;
  Description: string;
  Category: string;
  Type: 'Income' | 'Expense';
  Value: number;
  /** Database id (present once saved). */
  Id?: string;
  /** Real transaction date, YYYY-MM-DD. */
  TxDate?: string;
  /** What the line is: spending, income, investment, card bill payment, own transfer, coupon... */
  Kind?: import('@/lib/cashflow').Kind;
  Source?: string;
  ExternalId?: string | null;
  Counterparty?: string | null;
  Merchant?: string | null;
  InstallmentN?: number | null;
  InstallmentTotal?: number | null;
  StatementMonth?: string | null;
  Note?: string | null;
  Owner?: string | null;
}

export interface BudgetEntry {
  Category: string;
  Budget: number;
}

export interface Settings {
  classifications: string[];
  institutions: string[];
  productTypes: string[];
  assets: string[];
  incomeCategories: string[];
  expenseCategories: string[];
}
