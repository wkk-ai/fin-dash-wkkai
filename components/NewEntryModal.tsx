"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { CustomCombobox } from "@/components/CustomCombobox";
import { AssetEntry, CountryCode, HoldingCurrency, MovementEntry } from "@/types/database";
import { moneyText, useCurrency } from "@/lib/currency-context";
import { COINS, COUNTRIES, coinOf, countryOf, homeOf, ownAmount, priceOf, priceRows, symbolOf } from "@/lib/holding-currency";
import {
  fetchSettings as fetchSettingsData,
  fetchNetWorth,
  appendMovements,
  applyNetWorth,
} from "@/lib/supabase-data";
import { latestMonth, monthRows, planNetWorthWrite, type WriteMode } from "@/lib/networth-write";
import MonthImpact, { monthLabel } from "./new-entry/MonthImpact";
import { loadEntryMemory, saveEntryMemory } from "@/lib/entry-memory";
import { useTranslation } from "@/lib/i18n";
import Portal from "./Portal";
import AIImportModal from "./AIImportModal";
import CsvImportPanel from "./new-entry/CsvImportPanel";
import Link from "next/link";
import { parsePortfolioCsv } from "./new-entry/helpers";
import {
  buildAssetRelations,
  newRowId,
  snapshotBeforeDate,
} from "./new-entry/helpers";
import MonthYearPicker from "./MonthYearPicker";
import { firstOfMonthDbDate, normalizeDbDateToMonthStart, monthKeyFromDbDate } from "@/lib/utils";

interface Props {
  onClose: () => void;
  /** Open directly on a path: ai opens AI import; csv skips to CSV for portfolio */
  startAt?: "intent" | "ai" | "update" | "csv-portfolio" | "csv-movement";
  /** A month sent by the print reader (Importar prints): shown ready to review and import. */
  initialCsv?: string;
}

type Intent = "patrimonio" | "movimentacao";
type PortfolioMode = "update" | "single" | "batch" | "csv";
type MovementMode = "single" | "batch" | "csv";

type AssetDraft = {
  id: string;
  /** Saved row of the chosen month this card stands for. */
  rowId?: string;
  Classification: string;
  Institution: string;
  ProductType: string;
  Asset: string;
  Currency: HoldingCurrency;
  Country: CountryCode;
  /** In the holding's own currency, like prevValue. */
  Value: number;
  prevValue?: number;
};

type AssetRelations = ReturnType<typeof buildAssetRelations>;

/** Currency and country this asset already has (the newest row with its name; the bank decides between two). */
function moneyOfAsset(history: AssetEntry[], institution: string, asset: string): { Currency: HoldingCurrency; Country: CountryCode } {
  const same = history.filter((h) => h.Asset === asset).sort((a, b) => (monthKeyFromDbDate(a.Date) < monthKeyFromDbDate(b.Date) ? 1 : -1));
  const hit = same.find((h) => h.Institution === institution) ?? same[0];
  return hit ? { Currency: coinOf(hit), Country: countryOf(hit) } : { Currency: "BRL", Country: "BR" };
}

/** Currency and country of a holding, and what the amount is worth in reais. Picking the currency suggests the country. */
function MoneyPicker({ row, onChange, note }: { row: { Currency: HoldingCurrency; Country: CountryCode }; onChange: (p: { Currency?: HoldingCurrency; Country?: CountryCode }) => void; note: string }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1.5">
          <span className={labelClass}>{t("currency.label")}</span>
          <select value={row.Currency} onChange={(e) => { const c = e.target.value as HoldingCurrency; onChange({ Currency: c, Country: homeOf(c) }); }} className={fieldClass}>
            {COINS.map((c) => <option key={c.code} value={c.code}>{`${c.symbol} ${t(`currency.name.${c.code}`)}`}</option>)}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className={labelClass}>{t("portfolio.country")}</span>
          <select value={row.Country} onChange={(e) => onChange({ Country: e.target.value as CountryCode })} className={fieldClass}>
            {COUNTRIES.map((c) => <option key={c} value={c}>{t(`country.${c}`)}</option>)}
          </select>
        </label>
      </div>
      {note && <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{note}</p>}
    </>
  );
}

function assetEntryKey(row: {
  Classification: string;
  Institution: string;
  ProductType?: string;
  Asset: string;
}): string {
  const inst = row.Institution || row.Asset;
  const pt = row.ProductType || row.Asset;
  return `${row.Classification}|${inst}|${pt}|${row.Asset}`;
}

function filterProductTypesForRow(
  productTypes: string[],
  relations: AssetRelations,
  institution: string,
  classification: string
): string[] {
  let pool = productTypes;
  if (institution) {
    const set = relations.productTypesByInstitution[institution];
    if (set && set.size > 0) {
      const narrowed = productTypes.filter((p) => set.has(p));
      if (narrowed.length) pool = narrowed;
    }
  }
  if (classification) {
    const set = relations.productTypesByClass[classification];
    if (set && set.size > 0) {
      const narrowed = pool.filter((p) => set.has(p));
      if (narrowed.length) pool = narrowed;
    }
  }
  return pool;
}

function filterAssetsForRow(
  assets: string[],
  relations: AssetRelations,
  productType: string,
  institution: string,
  classification: string
): string[] {
  let pool = assets;
  if (productType) {
    const set = relations.assetsByProductType[productType];
    if (set && set.size > 0) {
      const narrowed = assets.filter((a) => set.has(a));
      if (narrowed.length) pool = narrowed;
    }
  } else if (institution) {
    const set = relations.assetsByInstitution[institution];
    if (set && set.size > 0) {
      const narrowed = assets.filter((a) => set.has(a));
      if (narrowed.length) pool = narrowed;
    }
  } else if (classification) {
    const set = relations.assetsByClass[classification];
    if (set && set.size > 0) {
      const narrowed = assets.filter((a) => set.has(a));
      if (narrowed.length) pool = narrowed;
    }
  }
  return pool;
}

type MovementDraft = {
  id: string;
  Description: string;
  Category: string;
  Value: number;
};

const fieldClass =
  "w-full bg-slate-50 dark:bg-[#0f172a] border-2 border-slate-100 dark:border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white focus:ring-0 focus:border-primary transition-all outline-none";
const labelClass =
  "text-[11px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 ml-1";

export default function NewEntryModal({ onClose, startAt = "intent", initialCsv }: Props) {
  const { t, formatCurrency, locale } = useTranslation();
  const { rates, hidden } = useCurrency();

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth()); // 0–11

  const [step, setStep] = useState<"intent" | "form">(
    startAt === "intent" || startAt === "ai" ? "intent" : "form"
  );
  const [showAI, setShowAI] = useState(startAt === "ai");
  const [intent, setIntent] = useState<Intent | null>(
    startAt === "csv-portfolio" || startAt === "update" ? "patrimonio" : startAt === "csv-movement" ? "movimentacao" : null
  );

  const [portfolioMode, setPortfolioMode] = useState<PortfolioMode>(
    startAt === "csv-portfolio" ? "csv" : "update"
  );
  // The reader sends the whole month; anything typed or uploaded only touches the rows it names.
  const [writeMode, setWriteMode] = useState<WriteMode>(initialCsv ? "replace" : "merge");
  /** A question before saving something that looks like a mistake. */
  const [ask, setAsk] = useState<{ text: string; actions: { label: string; run: () => void }[] } | null>(null);
  const [movementMode, setMovementMode] = useState<MovementMode>(
    startAt === "csv-movement" ? "csv" : "single"
  );
  const [movimentacaoType, setMovimentacaoType] = useState<"Income" | "Expense">("Expense");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successHint, setSuccessHint] = useState<string | null>(null);

  const [classifications, setClassifications] = useState<string[]>([]);
  const [institutions, setInstitutions] = useState<string[]>([]);
  const [productTypes, setProductTypes] = useState<string[]>([]);
  const [assets, setAssets] = useState<string[]>([]);
  const [incomeCategories, setIncomeCategories] = useState<string[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<string[]>([]);
  const [history, setHistory] = useState<AssetEntry[]>([]);
  const [dataReady, setDataReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // Single portfolio
  const [singleAsset, setSingleAsset] = useState({
    Classification: "",
    Institution: "",
    ProductType: "",
    Asset: "",
    Value: 0,
    Currency: "BRL" as HoldingCurrency,
    Country: "BR" as CountryCode,
  });

  // Update / batch portfolio
  const [assetDrafts, setAssetDrafts] = useState<AssetDraft[]>([]);
  const [lastSnapshotLabel, setLastSnapshotLabel] = useState<string | null>(null);

  // CSV portfolio preview
  const [csvAssets, setCsvAssets] = useState<AssetEntry[]>([]);

  // Single movement
  const [singleMovement, setSingleMovement] = useState({
    Description: "",
    Category: "",
    Value: 0,
  });

  // Batch movements
  const [movementDrafts, setMovementDrafts] = useState<MovementDraft[]>([
    { id: newRowId(), Description: "", Category: "", Value: 0 },
  ]);
  const [csvMovements, setCsvMovements] = useState<MovementEntry[]>([]);

  useEffect(() => {
    if (startAt === "ai") setShowAI(true);
    if (startAt === "csv-portfolio") {
      setIntent("patrimonio");
      setPortfolioMode("csv");
      setStep("form");
      if (initialCsv) {
        const result = parsePortfolioCsv(initialCsv);
        if (result.ok) {
          setCsvAssets(result.rows);
          setSuccessHint(t("entry.fromReader", { n: result.rows.length }));
        } else {
          setError(result.error);
        }
      }
    }
    if (startAt === "csv-movement") {
      setIntent("movimentacao");
      setMovementMode("csv");
      setStep("form");
    }
  }, [startAt, initialCsv]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showAI) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, showAI]);

  const load = useCallback(() => {
    setLoadFailed(false);
    Promise.all([fetchSettingsData(), fetchNetWorth()])
      .then(([settings, netWorth]) => {
        const sortedClasses = (settings.classifications || []).sort((a, b) => a.localeCompare(b));
        const sortedInstitutions = (settings.institutions || []).sort((a, b) => a.localeCompare(b));
        const sortedProductTypes = (settings.productTypes || []).sort((a, b) => a.localeCompare(b));
        const sortedAssets = (settings.assets || []).sort((a, b) => a.localeCompare(b));
        setClassifications(sortedClasses);
        setInstitutions(sortedInstitutions);
        setProductTypes(sortedProductTypes);
        setAssets(sortedAssets);
        setIncomeCategories(settings.incomeCategories || []);
        setExpenseCategories(settings.expenseCategories || []);
        setHistory(netWorth);

        const mem = loadEntryMemory();
        setSingleAsset({
          Classification: mem.classification || "",
          Institution: mem.institution || "",
          ProductType: mem.productType || "",
          Asset: mem.asset || "",
          Value: 0,
          ...moneyOfAsset(netWorth, mem.institution || "", mem.asset || ""),
        });
        setSingleMovement({
          Description: "",
          Category: mem.categoryExpense || "",
          Value: 0,
        });
        setDataReady(true);
      })
      .catch(() => setLoadFailed(true));
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- first read of the lists
  useEffect(load, [load]);

  // Rebuild "Antes" relative to the selected month (latest snapshot before it)
  useEffect(() => {
    if (!dataReady) return;
    const target = firstOfMonthDbDate(selectedYear, selectedMonth);
    const ref = snapshotBeforeDate(history, target);
    const existing = monthRows(history, monthKeyFromDbDate(target));

    setLastSnapshotLabel(ref?.dateStr ?? null);

    // One card per saved row of the month (two rows with the same name stay two), then last month's assets that are not in it yet.
    const prevLeft = new Map<string, AssetEntry[]>();
    (ref?.assets || []).forEach((a) => prevLeft.set(assetEntryKey(a), [...(prevLeft.get(assetEntryKey(a)) || []), a]));
    const card = (base: AssetEntry, cur?: AssetEntry, prev?: AssetEntry): AssetDraft => ({
      id: newRowId(),
      rowId: cur?.Id,
      Classification: base.Classification,
      Institution: base.Institution || base.Asset,
      ProductType: base.ProductType || base.Asset,
      Asset: base.Asset,
      Currency: coinOf(base),
      Country: countryOf(base),
      Value: cur ? ownAmount(cur) : 0,
      prevValue: prev && ownAmount(prev),
    });
    const drafts = existing.map((cur) => card(cur, cur, prevLeft.get(assetEntryKey(cur))?.shift()));
    prevLeft.forEach((rows) => rows.forEach((prev) => drafts.push(card(prev, undefined, prev))));
    if (drafts.length === 0) drafts.push({ id: newRowId(), Classification: "", Institution: "", ProductType: "", Asset: "", Currency: "BRL", Country: "BR", Value: 0 });
    const inReais = (r: AssetDraft, v?: number) => (v || 0) * (priceOf(rates, r.Currency, monthKeyFromDbDate(target)) ?? 1);
    drafts.sort((a, b) => inReais(b, b.prevValue || b.Value) - inReais(a, a.prevValue || a.Value));
    setAssetDrafts(drafts);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rates only order the list: a late answer must not wipe what was typed
  }, [dataReady, history, selectedYear, selectedMonth]);

  useEffect(() => {
    const cats = movimentacaoType === "Income" ? incomeCategories : expenseCategories;
    const mem = loadEntryMemory();
    const preferred =
      movimentacaoType === "Income" ? mem.categoryIncome : mem.categoryExpense;
    setSingleMovement((prev) => ({
      ...prev,
      Category: preferred && cats.includes(preferred) ? preferred : cats[0] || "",
    }));
    setMovementDrafts((rows) =>
      rows.map((r) => ({
        ...r,
        Category:
          preferred && cats.includes(preferred)
            ? preferred
            : cats.includes(r.Category)
              ? r.Category
              : cats[0] || "",
      }))
    );
  }, [movimentacaoType, incomeCategories, expenseCategories]);

  const relations = useMemo(() => buildAssetRelations(history), [history]);

  const filteredInstitutions = useMemo(() => {
    if (!singleAsset.Classification) return institutions;
    const set = relations.institutionsByClass[singleAsset.Classification];
    if (!set || set.size === 0) return institutions;
    const list = Array.from(set);
    return institutions.filter((i) => list.includes(i)).length
      ? institutions.filter((i) => list.includes(i))
      : institutions;
  }, [singleAsset.Classification, institutions, relations]);

  const filteredProductTypes = useMemo(
    () =>
      filterProductTypesForRow(
        productTypes,
        relations,
        singleAsset.Institution,
        singleAsset.Classification
      ),
    [singleAsset.Institution, singleAsset.Classification, productTypes, relations]
  );

  const filteredAssets = useMemo(
    () =>
      filterAssetsForRow(
        assets,
        relations,
        singleAsset.ProductType,
        singleAsset.Institution,
        singleAsset.Classification
      ),
    [
      singleAsset.ProductType,
      singleAsset.Institution,
      singleAsset.Classification,
      assets,
      relations,
    ]
  );

  const productTypeLabel =
    t("entry.productType") !== "entry.productType"
      ? t("entry.productType")
      : t("settings.productType");

  const categories =
    movimentacaoType === "Income" ? incomeCategories : expenseCategories;

  const targetDateDb = firstOfMonthDbDate(selectedYear, selectedMonth);
  const targetMonthKey = monthKeyFromDbDate(targetDateDb);

  /** The rows the current tab would save. */
  const { rows: rowsToSave, missing: missingRates } = useMemo(() => {
    const typed = ((): AssetEntry[] => {
    if (portfolioMode === "csv") return csvAssets.map((r) => ({ ...r, Date: normalizeDbDateToMonthStart(r.Date || targetDateDb) }));
    if (portfolioMode === "single") {
      return [{ Date: targetDateDb, Classification: singleAsset.Classification, Institution: singleAsset.Institution, ProductType: singleAsset.ProductType || singleAsset.Asset, Asset: singleAsset.Asset, Value: singleAsset.Value, Currency: singleAsset.Currency, Country: singleAsset.Country }];
    }
    return assetDrafts.filter((r) => r.Value !== 0).map((r) => ({
      Id: r.rowId, Date: targetDateDb, Classification: r.Classification, Institution: r.Institution, ProductType: r.ProductType || r.Asset, Asset: r.Asset, Value: r.Value, Currency: r.Currency, Country: r.Country,
    }));
    })();
    // A saved amount that was not touched keeps the rate it was saved with.
    const kept = typed.map((r) => {
      const was = r.Id ? history.find((h) => h.Id === r.Id) : undefined;
      return was && r.Currency !== "BRL" && coinOf(was) === r.Currency && was.ValueLocal === r.Value ? { ...r, Value: was.Value, ValueLocal: was.ValueLocal } : r;
    });
    return priceRows(kept, rates);
  }, [portfolioMode, csvAssets, singleAsset, assetDrafts, targetDateDb, history, rates]);
  const mode: WriteMode = portfolioMode === "single" ? "merge" : writeMode;
  const impact = useMemo(
    () => (portfolioMode === "single" ? [] : planNetWorthWrite(history, rowsToSave, mode).months),
    [history, rowsToSave, mode, portfolioMode]
  );

  // Any change in the form answers the question: ask again on the next save.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAsk(null);
  }, [rowsToSave, mode]);

  /** What the typed amount is worth in reais, and at which rate. */
  const rateNote = (r: { Currency: HoldingCurrency; Value: number }) => {
    if (r.Currency === "BRL") return "";
    const price = priceOf(rates, r.Currency, targetMonthKey);
    if (!price) return t("entry.errRate", { c: t(`currency.name.${r.Currency}`) });
    return t("entry.worth", { v: formatCurrency(r.Value * price), c: t(`currency.name.${r.Currency}`), rate: new Intl.NumberFormat(locale, { style: "currency", currency: "BRL", maximumFractionDigits: 4 }).format(price) });
  };

  const isPortfolio = intent === "patrimonio";
  const isIncome = movimentacaoType === "Income";
  const accent = isPortfolio
    ? "blue"
    : isIncome
      ? "emerald"
      : "rose";
  const primaryBtn =
    accent === "blue"
      ? "bg-blue-500 hover:bg-blue-600 shadow-blue-500/25"
      : accent === "emerald"
        ? "bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/25"
        : "bg-rose-500 hover:bg-rose-600 shadow-rose-500/25";
  const accentText =
    accent === "blue"
      ? "text-blue-500"
      : accent === "emerald"
        ? "text-emerald-500"
        : "text-rose-500";

  const openForm = (next: Intent, mode?: PortfolioMode | MovementMode) => {
    setError(null);
    setSuccessHint(null);
    setIntent(next);
    setAsk(null);
    // A new asset goes into the last closing by default: alone in an open month it would look like the whole net worth.
    const last = next === "patrimonio" && mode === "single" ? latestMonth(history) : null;
    setSelectedYear(last ? Number(last.slice(0, 4)) : now.getFullYear());
    setSelectedMonth(last ? Number(last.slice(5)) - 1 : now.getMonth());
    if (next === "patrimonio") {
      setPortfolioMode((mode as PortfolioMode) || "update");
    } else {
      setMovementMode((mode as MovementMode) || "single");
    }
    setStep("form");
  };

  const resetAfterSave = (keepOpen: boolean) => {
    setError(null);
    setSingleAsset((prev) => ({ ...prev, Value: 0 }));
    setSingleMovement((prev) => ({ ...prev, Description: "", Value: 0 }));
    setCsvAssets([]);
    setCsvMovements([]);
    if (movementMode === "batch") {
      setMovementDrafts([{ id: newRowId(), Description: "", Category: categories[0] || "", Value: 0 }]);
    }
    if (!keepOpen) {
      setSuccessHint(null);
      onClose();
    }
  };

  const rememberPortfolio = (row: {
    Classification: string;
    Institution: string;
    ProductType?: string;
    Asset: string;
  }) => {
    saveEntryMemory({
      classification: row.Classification,
      institution: row.Institution,
      productType: row.ProductType || row.Asset,
      asset: row.Asset,
    });
  };

  const rememberCategory = (category: string) => {
    if (movimentacaoType === "Income") saveEntryMemory({ categoryIncome: category });
    else saveEntryMemory({ categoryExpense: category });
  };

  const handleSavePortfolio = async (andAnother: boolean, sure = false) => {
    setLoading(true);
    setError(null);
    setSuccessHint(null);
    setAsk(null);
    try {
      const rows = rowsToSave;
      if (portfolioMode === "csv" && rows.length === 0) return setError(t("entry.errCsv"));
      if (portfolioMode === "update" && rows.length === 0) return setError(t("entry.errUpdateValues"));
      if (portfolioMode === "batch" && rows.length === 0) return setError(t("entry.errBatchValues"));
      if (portfolioMode !== "csv" && rows.some((r) => !r.Asset || !r.Institution || !r.Classification)) return setError(t("entry.errFillAssetFields"));
      if (missingRates.length) return setError(t("entry.errRate", { c: missingRates.map((c) => t(`currency.name.${c}`)).join(", ") }));
      if (portfolioMode === "single" && !rows[0].Value) return setError(t("entry.errValue"));

      // Always compared with the database as it is now, not with what was read when the window opened.
      const fresh = await fetchNetWorth();
      const saved = monthRows(fresh, targetMonthKey);
      const plan = planNetWorthWrite(fresh, rows, mode);
      const month = monthLabel(targetMonthKey, locale);

      if (portfolioMode === "single" && saved.length === 0 && fresh.length > 0) {
        const last = latestMonth(fresh)!;
        setAsk({
          text: t("entry.askOpenMonth", { month }),
          actions: [
            { label: t("entry.askUseLast", { month: monthLabel(last, locale) }), run: () => { setSelectedYear(Number(last.slice(0, 4))); setSelectedMonth(Number(last.slice(5)) - 1); } },
            { label: t("entry.askCloseMonth", { month }), run: () => setPortfolioMode("update") },
          ],
        });
        return;
      }
      if (!sure) {
        const again = { label: t("entry.askSaveAnyway"), run: () => void handleSavePortfolio(andAnother, true) };
        const was = portfolioMode === "single" && plan.upsert[0]?.Id ? saved.find((r) => r.Id === plan.upsert[0].Id) : undefined;
        if (was) return setAsk({ text: t("entry.askExists", { asset: was.Asset, month, before: formatCurrency(was.Value), after: formatCurrency(rows[0].Value) }), actions: [again] });
        const blank = portfolioMode !== "csv" && portfolioMode !== "single" && saved.length === 0 ? assetDrafts.filter((r) => r.Value === 0 && r.prevValue) : [];
        if (blank.length) return setAsk({ text: t("entry.askBlank", { n: blank.length, month, list: blank.slice(0, 8).map((r) => r.Asset).join(", ") + (blank.length > 8 ? "…" : "") }), actions: [again] });
      }

      await applyNetWorth({ upsert: plan.upsert, remove: plan.remove.map((r) => r.Id!) });
      if (portfolioMode !== "csv") rememberPortfolio(rows[0]);
      const note = plan.noCurve.length ? t("entry.noCurve", { n: plan.noCurve.length }) : plan.keptCurve.length ? t("entry.keptCurve", { n: plan.keptCurve.length }) : "";
      if (note) window.dispatchEvent(new CustomEvent("show-success-toast", { detail: { message: note } }));
      else window.dispatchEvent(new CustomEvent("asset-added-success"));
      window.dispatchEvent(new CustomEvent("asset-added"));
      if (andAnother) {
        setHistory(await fetchNetWorth());
        setSuccessHint(t("entry.savedMore"));
      }
      resetAfterSave(andAnother);
    } catch (e) {
      console.error(e);
      setError(t("entry.errSave"));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveMovement = async (andAnother: boolean) => {
    setLoading(true);
    setError(null);
    setSuccessHint(null);
    try {
      const dateDb = firstOfMonthDbDate(selectedYear, selectedMonth);

      if (movementMode === "csv") {
        if (csvMovements.length === 0) {
          setError(t("entry.errCsv"));
          return;
        }
        await appendMovements(csvMovements.map((item) => ({ ...item, Date: normalizeDbDateToMonthStart(item.Date || dateDb) })));
        window.dispatchEvent(new CustomEvent("movement-added-success"));
        window.dispatchEvent(new CustomEvent("movement-added"));
        resetAfterSave(false);
        return;
      }

      const items: MovementEntry[] =
        movementMode === "single"
          ? [
              {
                Date: dateDb,
                Description: singleMovement.Description.trim(),
                Category: singleMovement.Category,
                Type: movimentacaoType,
                Value: singleMovement.Value,
              },
            ]
          : movementDrafts
              .filter((r) => r.Description.trim() && r.Value !== 0)
              .map((r) => ({
                Date: dateDb,
                Description: r.Description.trim(),
                Category: r.Category,
                Type: movimentacaoType,
                Value: r.Value,
              }));

      if (movementMode === "single") {
        if (!items[0].Description) {
          setError(t("entry.errDescription"));
          return;
        }
        if (!items[0].Value) {
          setError(t("entry.errValue"));
          return;
        }
        if (!items[0].Category) {
          setError(t("entry.errCategory"));
          return;
        }
      } else if (items.length === 0) {
        setError(t("entry.errMovementRows"));
        return;
      }

      await appendMovements(items);
      rememberCategory(items[0].Category);
      window.dispatchEvent(new CustomEvent("movement-added-success"));
      window.dispatchEvent(new CustomEvent("movement-added"));
      if (andAnother) {
        setSuccessHint(t("entry.savedMore"));
        resetAfterSave(true);
      } else {
        resetAfterSave(false);
      }
    } catch {
      setError(t("entry.errSave"));
    } finally {
      setLoading(false);
    }
  };

  const fillPrevValues = () => {
    setAssetDrafts((rows) =>
      rows.map((r) => ({
        ...r,
        Value: r.prevValue != null ? r.prevValue : r.Value,
      }))
    );
  };

  const addAssetCard = () => {
    setAssetDrafts((rows) => [
      ...rows,
      {
        id: newRowId(),
        Classification: loadEntryMemory().classification || classifications[0] || "",
        Institution: loadEntryMemory().institution || "",
        ProductType: loadEntryMemory().productType || "",
        Asset: "",
        Currency: "BRL",
        Country: "BR",
        Value: 0,
      },
    ]);
  };

  const addMovementCard = () => {
    setMovementDrafts((rows) => [
      ...rows,
      {
        id: newRowId(),
        Description: "",
        Category: categories[0] || "",
        Value: 0,
      },
    ]);
  };

  if (showAI) {
    return (
      <AIImportModal
        onClose={() => {
          setShowAI(false);
          if (startAt === "ai") onClose();
        }}
      />
    );
  }

  const title =
    step === "intent"
      ? t("entry.title")
      : isPortfolio
        ? t("entry.portfolio")
        : isIncome
          ? t("entry.income")
          : t("entry.expense");

  return (
    <Portal>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center md:items-center bg-black/50 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="w-full max-w-lg md:max-w-xl bg-white dark:bg-[#1e293b] rounded-t-3xl md:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in slide-in-from-bottom-4 md:zoom-in-95 duration-200 max-h-[92vh] flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* Header */}
          <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {step === "form" && (
                <button
                  type="button"
                  onClick={() => {
                    setStep("intent");
                    setError(null);
                  }}
                  className="p-2 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400"
                  aria-label={t("common.back")}
                >
                  <span className="material-symbols-outlined block">arrow_back</span>
                </button>
              )}
              <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate">{title}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full text-slate-400"
              aria-label={t("common.close")}
            >
              <span className="material-symbols-outlined block">close</span>
            </button>
          </div>

          <div className="overflow-y-auto flex-1 p-5 space-y-5">
            {loadFailed && (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm font-semibold text-foreground">{t("entry.errLoadLists")}</p>
                <button type="button" onClick={load} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90">{t("closing.retry")}</button>
              </div>
            )}
            {!dataReady && !loadFailed && (
              <div className="flex justify-center py-10">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              </div>
            )}

            {dataReady && step === "intent" && (
              <div className="space-y-3">
                {[
                  { key: "close", icon: "event_available", tone: "text-primary", href: "/import" },
                  { key: "move", icon: "swap_horiz", tone: "text-rose-500", run: () => openForm("movimentacao", "single") },
                  { key: "asset", icon: "add_chart", tone: "text-emerald-500", run: () => openForm("patrimonio", "single") },
                ].map((o) => {
                  const inner = (
                    <>
                      <span className={`material-symbols-outlined text-3xl ${o.tone}`}>{o.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-foreground">{t(`entry.pick.${o.key}`)}</span>
                        <span className="block text-xs text-slate-500 mt-0.5">{t(`entry.pick.${o.key}Desc`)}</span>
                      </span>
                      <span className="material-symbols-outlined text-slate-400">chevron_right</span>
                    </>
                  );
                  const cls = "w-full flex items-center gap-4 p-4 rounded-2xl border border-border bg-surface hover:border-primary/50 hover:bg-primary/5 text-left transition-colors";
                  return o.href ? (
                    <Link key={o.key} href={o.href} onClick={onClose} className={cls}>{inner}</Link>
                  ) : (
                    <button key={o.key} type="button" onClick={o.run} className={cls}>{inner}</button>
                  );
                })}
              </div>
            )}

            {dataReady && step === "form" && intent === "patrimonio" && (
              <>
                <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0f172a] overflow-x-auto">
                  {(
                    [
                      ["update", "entry.modeUpdate"],
                      ["single", "entry.modeSingle"],
                      ["batch", "entry.modeBatch"],
                      ["csv", "entry.modeCsv"],
                    ] as const
                  ).map(([mode, key]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setPortfolioMode(mode);
                        setError(null);
                      }}
                      className={`flex-1 min-w-[4.5rem] px-2 py-2 text-[11px] font-bold rounded-lg whitespace-nowrap transition-all ${
                        portfolioMode === mode
                          ? "bg-white dark:bg-slate-800 text-blue-500 shadow-sm"
                          : "text-slate-500"
                      }`}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>

                {portfolioMode !== "csv" && (
                  <MonthYearPicker
                    year={selectedYear}
                    month={selectedMonth}
                    onChange={(y, m) => {
                      setSelectedYear(y);
                      setSelectedMonth(m);
                    }}
                    label={t("entry.snapshotMonth")}
                  />
                )}

                {portfolioMode === "update" && (
                  <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-3 text-sm">
                    <p className="font-bold text-foreground">{t("entry.updateHowTitle")}</p>
                    <ul className="text-xs text-slate-500 dark:text-slate-400 space-y-1.5 list-disc pl-4">
                      <li>
                        {t("entry.updateHowTarget", { date: targetDateDb })}
                      </li>
                      <li>
                        {lastSnapshotLabel
                          ? t("entry.updateHowRef", {
                              date: lastSnapshotLabel,
                              target: targetDateDb,
                            })
                          : t("entry.updateHowRefNone")}
                      </li>
                    </ul>
                  </div>
                )}

                {impact.length > 0 && <MonthImpact months={impact} mode={mode} onModeChange={setWriteMode} />}

                {portfolioMode === "update" && lastSnapshotLabel && (
                  <p className="text-[11px] text-slate-500 -mt-1">
                    {t("entry.lastRecord", { date: lastSnapshotLabel })}
                  </p>
                )}

                {portfolioMode === "single" && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className={labelClass}>{t("entry.fValueIn", { s: symbolOf(singleAsset.Currency) })}</label>
                      <FormattedNumberInput
                        value={singleAsset.Value}
                        onChange={(n) => setSingleAsset((p) => ({ ...p, Value: n }))}
                        placeholder="0,00"
                        className={`${fieldClass} text-2xl font-bold`}
                        showSpinner={false}
                      />
                      <MoneyPicker row={singleAsset} onChange={(p) => setSingleAsset((r) => ({ ...r, ...p }))} note={rateNote(singleAsset)} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className={labelClass}>{t("portfolio.institution")}</label>
                        <CustomCombobox
                          options={filteredInstitutions}
                          value={singleAsset.Institution}
                          onChange={(val) =>
                            setSingleAsset((p) => {
                              const ptSet = relations.productTypesByInstitution[val];
                              const keepPt =
                                p.ProductType && ptSet?.has(p.ProductType) ? p.ProductType : "";
                              const assetPool = keepPt
                                ? relations.assetsByProductType[keepPt]
                                : relations.assetsByInstitution[val];
                              const keepAsset =
                                p.Asset && assetPool?.has(p.Asset) ? p.Asset : "";
                              return {
                                ...p,
                                Institution: val,
                                ProductType: keepPt,
                                Asset: keepAsset,
                              };
                            })
                          }
                          placeholder={t("entry.exInstitution")}
                          className={fieldClass}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className={labelClass}>{t("settings.classification")}</label>
                        <CustomCombobox
                          options={classifications}
                          value={singleAsset.Classification}
                          onChange={(val) =>
                            setSingleAsset((p) => ({ ...p, Classification: val }))
                          }
                          placeholder={t("entry.exClass")}
                          className={fieldClass}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className={labelClass}>{productTypeLabel}</label>
                      <CustomCombobox
                        options={filteredProductTypes}
                        value={singleAsset.ProductType}
                        onChange={(val) =>
                          setSingleAsset((p) => {
                            const assetSet = relations.assetsByProductType[val];
                            const keepAsset =
                              p.Asset && assetSet?.has(p.Asset) ? p.Asset : "";
                            return { ...p, ProductType: val, Asset: keepAsset };
                          })
                        }
                        placeholder={productTypeLabel}
                        className={fieldClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className={labelClass}>{t("portfolio.asset")}</label>
                      <CustomCombobox
                        options={filteredAssets}
                        value={singleAsset.Asset}
                        onChange={(val) => {
                          const pt = singleAsset.ProductType || val;
                          const guessClass =
                            relations.classByAssetInst[
                              `${singleAsset.Institution}::${pt}::${val}`
                            ] ||
                            relations.classByAssetInst[
                              `${singleAsset.Institution}::${val}`
                            ] ||
                            singleAsset.Classification;
                          setSingleAsset((p) => ({
                            ...p,
                            Asset: val,
                            Classification: guessClass || p.Classification,
                            ...(history.some((h) => h.Asset === val) ? moneyOfAsset(history, p.Institution, val) : {}),
                          }));
                        }}
                        placeholder={t("entry.exAsset")}
                        className={fieldClass}
                      />
                    </div>
                  </div>
                )}

                {(portfolioMode === "update" || portfolioMode === "batch") && (
                  <div className="space-y-3">
                    {portfolioMode === "update" && (
                      <button
                        type="button"
                        onClick={fillPrevValues}
                        className="text-xs font-bold text-blue-500 hover:underline"
                      >
                        {t("entry.copyPrevValues")}
                      </button>
                    )}
                    {assetDrafts.map((row) => {
                      const rowProductTypes = filterProductTypesForRow(
                        productTypes,
                        relations,
                        row.Institution,
                        row.Classification
                      );
                      const rowAssets = filterAssetsForRow(
                        assets,
                        relations,
                        row.ProductType,
                        row.Institution,
                        row.Classification
                      );
                      return (
                      <div
                        key={row.id}
                        className="rounded-2xl border border-border bg-slate-50/80 dark:bg-slate-900/40 p-4 space-y-3"
                      >
                        {portfolioMode === "batch" ? (
                          <>
                            <div className="flex justify-between gap-2">
                              <CustomCombobox
                                options={rowAssets}
                                value={row.Asset}
                                onChange={(val) =>
                                  setAssetDrafts((rows) =>
                                    rows.map((r) =>
                                      r.id === row.id ? { ...r, Asset: val, ...(history.some((h) => h.Asset === val) ? moneyOfAsset(history, r.Institution, val) : {}) } : r
                                    )
                                  )
                                }
                                placeholder={t("portfolio.asset")}
                                className={fieldClass}
                              />
                              {assetDrafts.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAssetDrafts((rows) => rows.filter((r) => r.id !== row.id))
                                  }
                                  className="text-slate-400 hover:text-red-500 shrink-0"
                                >
                                  <span className="material-symbols-outlined">delete</span>
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <CustomCombobox
                                options={institutions}
                                value={row.Institution}
                                onChange={(val) =>
                                  setAssetDrafts((rows) =>
                                    rows.map((r) => {
                                      if (r.id !== row.id) return r;
                                      const ptSet = relations.productTypesByInstitution[val];
                                      const keepPt =
                                        r.ProductType && ptSet?.has(r.ProductType)
                                          ? r.ProductType
                                          : "";
                                      const assetPool = keepPt
                                        ? relations.assetsByProductType[keepPt]
                                        : relations.assetsByInstitution[val];
                                      const keepAsset =
                                        r.Asset && assetPool?.has(r.Asset) ? r.Asset : "";
                                      return {
                                        ...r,
                                        Institution: val,
                                        ProductType: keepPt,
                                        Asset: keepAsset,
                                      };
                                    })
                                  )
                                }
                                placeholder={t("portfolio.institution")}
                                className={fieldClass}
                              />
                              <CustomCombobox
                                options={classifications}
                                value={row.Classification}
                                onChange={(val) =>
                                  setAssetDrafts((rows) =>
                                    rows.map((r) =>
                                      r.id === row.id ? { ...r, Classification: val } : r
                                    )
                                  )
                                }
                                placeholder={t("settings.classification")}
                                className={fieldClass}
                              />
                            </div>
                            <CustomCombobox
                              options={rowProductTypes}
                              value={row.ProductType}
                              onChange={(val) =>
                                setAssetDrafts((rows) =>
                                  rows.map((r) => {
                                    if (r.id !== row.id) return r;
                                    const assetSet = relations.assetsByProductType[val];
                                    const keepAsset =
                                      r.Asset && assetSet?.has(r.Asset) ? r.Asset : "";
                                    return { ...r, ProductType: val, Asset: keepAsset };
                                  })
                                )
                              }
                              placeholder={productTypeLabel}
                              className={fieldClass}
                            />
                          </>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-foreground truncate">{row.Asset}</p>
                                <p className="text-xs text-slate-500 truncate">
                                  {row.Institution} · {row.Classification}
                                </p>
                                {row.prevValue != null && (
                                  <p className="text-[11px] text-slate-400 mt-1">
                                    {t("entry.beforeLabel", {
                                      amount: moneyText(locale, row.Currency, row.prevValue, hidden),
                                      date: lastSnapshotLabel || "—",
                                    })}
                                  </p>
                                )}
                              </div>
                            </div>
                            <CustomCombobox
                              options={rowProductTypes}
                              value={row.ProductType}
                              onChange={(val) =>
                                setAssetDrafts((rows) =>
                                  rows.map((r) =>
                                    r.id === row.id ? { ...r, ProductType: val } : r
                                  )
                                )
                              }
                              placeholder={productTypeLabel}
                              className={fieldClass}
                            />
                          </div>
                        )}
                        <FormattedNumberInput
                          value={row.Value}
                          onChange={(n) =>
                            setAssetDrafts((rows) =>
                              rows.map((r) => (r.id === row.id ? { ...r, Value: n } : r))
                            )
                          }
                          placeholder={row.Currency === "BRL" ? t("entry.newValue") : `${t("entry.newValue")} (${symbolOf(row.Currency)})`}
                          className={`${fieldClass} font-semibold`}
                          showSpinner={false}
                        />
                        {portfolioMode === "batch" ? (
                          <MoneyPicker row={row} onChange={(p) => setAssetDrafts((rows) => rows.map((r) => (r.id === row.id ? { ...r, ...p } : r)))} note={rateNote(row)} />
                        ) : (
                          row.Currency !== "BRL" && <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{rateNote(row)}</p>
                        )}
                      </div>
                    );
                    })}
                    {portfolioMode === "batch" && (
                      <button
                        type="button"
                        onClick={addAssetCard}
                        className={`flex items-center gap-2 text-sm font-bold ${accentText}`}
                      >
                        <span className="material-symbols-outlined text-[18px]">add_circle</span>
                        {t("entry.addAnother")}
                      </button>
                    )}
                  </div>
                )}

                {portfolioMode === "csv" && (
                  <div className="space-y-4">
                    <CsvImportPanel
                      kind="portfolio"
                      onError={setError}
                      onParsed={(rows) => {
                        setError(null);
                        setCsvAssets(rows);
                        setSuccessHint(t("entry.rowsReady", { n: rows.length }));
                      }}
                    />
                    {csvAssets.length > 0 && (
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-border divide-y divide-border text-sm">
                        {csvAssets.map((r, i) => (
                          <div key={`${r.Asset}-${i}`} className="px-3 py-2 flex justify-between gap-2">
                            <span className="truncate text-foreground">
                              {r.Asset}
                              <span className="text-slate-400"> · {r.Institution}</span>
                            </span>
                            <span className="font-semibold shrink-0">{moneyText(locale, coinOf(r), r.ValueLocal ?? r.Value, hidden)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAI(true)}
                      className="text-xs font-bold text-primary hover:underline"
                    >
                      Prefere importar com IA?
                    </button>
                  </div>
                )}
              </>
            )}

            {dataReady && step === "form" && intent === "movimentacao" && (
              <>
                <div className="p-1 rounded-xl bg-slate-100 dark:bg-[#0f172a] flex border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setMovimentacaoType("Income")}
                    className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all ${
                      movimentacaoType === "Income"
                        ? "bg-white dark:bg-slate-800 shadow-md text-emerald-500"
                        : "text-slate-500"
                    }`}
                  >
                    {t("entry.income")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovimentacaoType("Expense")}
                    className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all ${
                      movimentacaoType === "Expense"
                        ? "bg-white dark:bg-slate-800 shadow-md text-rose-500"
                        : "text-slate-500"
                    }`}
                  >
                    {t("entry.expense")}
                  </button>
                </div>

                <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0f172a]">
                  {(
                    [
                      ["single", "entry.modeOne"],
                      ["batch", "entry.modeMany"],
                      ["csv", "entry.modeCsv"],
                    ] as const
                  ).map(([mode, key]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setMovementMode(mode);
                        setError(null);
                      }}
                      className={`flex-1 py-2 text-xs font-bold rounded-lg ${
                        movementMode === mode
                          ? `bg-white dark:bg-slate-800 shadow-sm ${accentText}`
                          : "text-slate-500"
                      }`}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>

                {movementMode !== "csv" && (
                  <MonthYearPicker
                    year={selectedYear}
                    month={selectedMonth}
                    onChange={(y, m) => {
                      setSelectedYear(y);
                      setSelectedMonth(m);
                    }}
                    label={t("entry.month")}
                  />
                )}

                {movementMode === "single" && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className={labelClass}>{t("entry.fValue")}</label>
                      <FormattedNumberInput
                        value={singleMovement.Value}
                        onChange={(n) => setSingleMovement((p) => ({ ...p, Value: n }))}
                        placeholder="0,00"
                        className={`${fieldClass} text-2xl font-bold`}
                        showSpinner={false}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className={labelClass}>{t("entry.fDescription")}</label>
                      <input
                        type="text"
                        value={singleMovement.Description}
                        onChange={(e) =>
                          setSingleMovement((p) => ({ ...p, Description: e.target.value }))
                        }
                        placeholder={t("entry.exDescription")}
                        className={fieldClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className={labelClass}>{t("entry.fCategory")}</label>
                      <div className="flex flex-wrap gap-2">
                        {categories.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setSingleMovement((p) => ({ ...p, Category: cat }))}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                              singleMovement.Category === cat
                                ? `${accentText} border-current bg-current/10`
                                : "border-border text-slate-500"
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                      {categories.length === 0 && (
                        <CustomCombobox
                          options={[]}
                          value={singleMovement.Category}
                          onChange={(val) =>
                            setSingleMovement((p) => ({ ...p, Category: val }))
                          }
                          placeholder={t("entry.typeCategory")}
                          className={fieldClass}
                        />
                      )}
                    </div>
                  </div>
                )}

                {movementMode === "batch" && (
                  <div className="space-y-3">
                    {movementDrafts.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-2xl border border-border bg-slate-50/80 dark:bg-slate-900/40 p-4 space-y-3"
                      >
                        <div className="flex gap-2">
                          <FormattedNumberInput
                            value={row.Value}
                            onChange={(n) =>
                              setMovementDrafts((rows) =>
                                rows.map((r) => (r.id === row.id ? { ...r, Value: n } : r))
                              )
                            }
                            placeholder={t("ai.colValue")}
                            className={`${fieldClass} font-semibold`}
                            showSpinner={false}
                          />
                          {movementDrafts.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setMovementDrafts((rows) => rows.filter((r) => r.id !== row.id))
                              }
                              className="text-slate-400 hover:text-red-500"
                            >
                              <span className="material-symbols-outlined">delete</span>
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={row.Description}
                          onChange={(e) =>
                            setMovementDrafts((rows) =>
                              rows.map((r) =>
                                r.id === row.id ? { ...r, Description: e.target.value } : r
                              )
                            )
                          }
                          placeholder={t("entry.fDescription")}
                          className={fieldClass}
                        />
                        <CustomCombobox
                          options={categories}
                          value={row.Category}
                          onChange={(val) =>
                            setMovementDrafts((rows) =>
                              rows.map((r) => (r.id === row.id ? { ...r, Category: val } : r))
                            )
                          }
                          placeholder={t("entry.fCategory")}
                          className={fieldClass}
                        />
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addMovementCard}
                      className={`flex items-center gap-2 text-sm font-bold ${accentText}`}
                    >
                      <span className="material-symbols-outlined text-[18px]">add_circle</span>
                      {t("entry.addAnotherF")}
                    </button>
                  </div>
                )}

                {movementMode === "csv" && (
                  <div className="space-y-4">
                    <CsvImportPanel
                      kind="movement"
                      defaultType={movimentacaoType}
                      onError={setError}
                      onParsed={(rows) => {
                        setError(null);
                        setCsvMovements(rows);
                        setSuccessHint(t("entry.rowsReady", { n: rows.length }));
                      }}
                    />
                    {csvMovements.length > 0 && (
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-border divide-y divide-border text-sm">
                        {csvMovements.map((r, i) => (
                          <div
                            key={`${r.Description}-${i}`}
                            className="px-3 py-2 flex justify-between gap-2"
                          >
                            <span className="truncate">
                              {r.Description}
                              <span className="text-slate-400"> · {r.Category}</span>
                            </span>
                            <span className="font-semibold shrink-0">
                              {formatCurrency(r.Value)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {ask && (
              <div role="alert" className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-800 dark:text-amber-300">
                <p>{ask.text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ask.actions.map((a) => (
                    <button key={a.label} type="button" onClick={a.run} className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-slate-900 hover:bg-amber-400 cursor-pointer">
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400 flex items-start gap-2">
                <span className="material-symbols-outlined text-[18px] mt-0.5">error</span>
                <span>{error}</span>
              </div>
            )}
            {successHint && !error && (
              <div className="rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm font-medium text-green-700 dark:text-green-400 flex items-start gap-2">
                <span className="material-symbols-outlined text-[18px] mt-0.5">check_circle</span>
                <span>{successHint}</span>
              </div>
            )}
          </div>

          {dataReady && step === "form" && (
            <div className="px-5 py-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0f172a]/50 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-3 text-sm font-bold text-slate-500 hover:text-foreground order-3 sm:order-1"
              >
                {t("common.cancel")}
              </button>
              {((isPortfolio && portfolioMode !== "csv") ||
                (!isPortfolio && movementMode !== "csv")) && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    isPortfolio ? handleSavePortfolio(true) : handleSaveMovement(true)
                  }
                  className="px-4 py-3 text-sm font-bold text-slate-600 dark:text-slate-300 border border-border rounded-xl hover:bg-surface order-2 disabled:opacity-50"
                >
                  {t("entry.saveAndAnother")}
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  isPortfolio ? handleSavePortfolio(false) : handleSaveMovement(false)
                }
                className={`px-8 py-3 text-white text-sm font-bold rounded-xl shadow-lg transition-all active:scale-[0.97] disabled:opacity-50 order-1 sm:order-3 ${primaryBtn}`}
              >
                {loading ? t("common.saving") : t("common.save")}
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
