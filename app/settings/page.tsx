"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "@/lib/i18n";
import { AssetEntry, MovementEntry, Settings, BudgetEntry } from "@/types/database";
import { parseCustomDate } from "@/lib/utils";
import { PendingEdits, savePendingData, loadPendingData, clearPendingData, isPending } from "@/lib/pending-storage";
import { downloadJson, readBackup, restoreBackup } from "@/lib/backup";
import { type Backup, parseBackup } from "@/lib/backup-file";
import type { WriteMode } from "@/lib/networth-write";
import { useCurrency } from "@/lib/currency-context";
import { priceRows, withOwnAmount } from "@/lib/holding-currency";
import { ChangeHistory } from "@/components/settings/ChangeHistory";
import Portal from "@/components/Portal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { DataReviewModal, ProcessedRow } from "@/components/DataReviewModal";
import { useAuth } from "@/components/AuthProvider";
import { SettingsTabs, SettingsTab } from "@/components/settings/SettingsTabs";
import { SettingsSkeleton } from "@/components/settings/SettingsSkeleton";
import { StickySaveBar } from "@/components/settings/StickySaveBar";
import { TagListEditor } from "@/components/settings/TagListEditor";
import { BudgetsSection } from "@/components/settings/BudgetsSection";
import { DataSection, DataSectionRow } from "@/components/settings/DataSection";
import { DataHealth } from "@/components/settings/DataHealth";
import { ImportExportSection } from "@/components/settings/ImportExportSection";
import { AccountSection } from "@/components/settings/AccountSection";
import { parsePortfolioCsv } from "@/components/new-entry/helpers";
import {
    fetchNetWorth,
    fetchMovements as fetchMovementsData,
    fetchSettings as fetchSettingsData,
    applyNetWorth,
    renameNetWorthField,
    saveNetWorthRows,
    renameMovementCategory,
    replaceBudgets as replaceBudgetsData,
    saveCustomTags,
} from "@/lib/supabase-data";
import Papa from "papaparse";
import { BudgetSource } from "@/components/settings/BudgetSource";
import * as XLSX from "xlsx";

type TagKind = "classification" | "institution" | "product" | "asset" | "income" | "expense";

const SETTINGS_KEY: Record<TagKind, keyof Settings> = {
    classification: "classifications",
    institution: "institutions",
    product: "productTypes",
    asset: "assets",
    income: "incomeCategories",
    expense: "expenseCategories",
};

const TAG_SAVE_TYPE: Record<TagKind, string> = {
    classification: "classification",
    institution: "institution",
    product: "product_type",
    asset: "asset",
    income: "income_category",
    expense: "expense_category",
};

const DATA_FIELD: Record<"classification" | "institution" | "product" | "asset", "Classification" | "Institution" | "ProductType" | "Asset"> = {
    classification: "Classification",
    institution: "Institution",
    product: "ProductType",
    asset: "Asset",
};

function sortData(rows: AssetEntry[]): AssetEntry[] {
    return [...rows].sort((a, b) => {
        const dateA = parseCustomDate(a.Date).getTime();
        const dateB = parseCustomDate(b.Date).getTime();
        if (dateA !== dateB) return dateB - dateA;
        return b.Value - a.Value;
    });
}

const DATA_COLUMN = { classification: "classification", institution: "institution", product: "product_type", asset: "asset" } as const;

const sameRow = (a: AssetEntry, b: AssetEntry) =>
    a.Date === b.Date && a.Classification === b.Classification && a.Institution === b.Institution &&
    a.ProductType === b.ProductType && a.Asset === b.Asset && a.Value === b.Value && (a.ValueCurve ?? null) === (b.ValueCurve ?? null) &&
    a.Currency === b.Currency && a.Country === b.Country && (a.ValueLocal ?? null) === (b.ValueLocal ?? null);

/** What the table holds that the database does not: the touched rows only. */
function pendingEdits(original: AssetEntry[], current: AssetEntry[]): PendingEdits {
    const now = new Map(current.map((r) => [r.Id!, r]));
    const out: PendingEdits = { edited: {}, removed: [] };
    original.forEach((o) => {
        const c = now.get(o.Id!);
        if (!c) out.removed.push(o.Id!);
        else if (!sameRow(o, c)) out.edited[o.Id!] = c;
    });
    return out;
}

const withEdits = (rows: AssetEntry[], p: PendingEdits) =>
    rows.filter((r) => !p.removed.includes(r.Id!)).map((r) => p.edited[r.Id!] ?? r);

export default function SettingsPage() {
    const { t, locale } = useTranslation();
    const { user, signOut } = useAuth();
    const { rates } = useCurrency();

    const [data, setData] = useState<AssetEntry[]>([]);
    const [settings, setSettings] = useState<Settings>({
        classifications: [],
        institutions: [],
        productTypes: [],
        assets: [],
        incomeCategories: [],
        expenseCategories: [],
    });
    const [budgets, setBudgets] = useState<BudgetEntry[]>([]);
    const [movements, setMovements] = useState<MovementEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [renaming, setRenaming] = useState(false);
    const [saving, setSaving] = useState(false);
    const [activeTab, setActiveTab] = useState<SettingsTab>("tags");
    const [newClassification, setNewClassification] = useState("");
    const [newInstitution, setNewInstitution] = useState("");
    const [newProductType, setNewProductType] = useState("");
    const [newAsset, setNewAsset] = useState("");
    const [newIncomeCategory, setNewIncomeCategory] = useState("");
    const [newExpenseCategory, setNewExpenseCategory] = useState("");
    const [searchClassification, setSearchClassification] = useState("");
    const [searchInstitution, setSearchInstitution] = useState("");
    const [searchProduct, setSearchProduct] = useState("");
    const [searchAsset, setSearchAsset] = useState("");
    const [searchIncome, setSearchIncome] = useState("");
    const [searchExpense, setSearchExpense] = useState("");
    const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
    const [savingSettings, setSavingSettings] = useState<{ type: string | null }>({ type: null });
    const [importing, setImporting] = useState(false);
    const [importReviewOpen, setImportReviewOpen] = useState(false);
    const [importReviewData, setImportReviewData] = useState<ProcessedRow[]>([]);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [original, setOriginal] = useState<AssetEntry[]>([]);
    /** The row being edited, as it was when the pencil was clicked (for the X). */
    const beforeEditRef = useRef<AssetEntry | null>(null);
    const pending = useMemo(() => pendingEdits(original, data), [original, data]);
    const hasUserEdited = isPending(pending);

    const [sortConfig, setSortConfig] = useState<{ key: keyof AssetEntry; direction: "asc" | "desc" } | null>({
        key: "Date",
        direction: "desc",
    });
    const [selectedClassifications, setSelectedClassifications] = useState<string[]>([]);
    const [selectedInstitutions, setSelectedInstitutions] = useState<string[]>([]);
    const [selectedProductTypes, setSelectedProductTypes] = useState<string[]>([]);
    const [selectedAssets, setSelectedAssets] = useState<string[]>([]);

    const [modalConfig, setModalConfig] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        confirmLabel: string;
        onConfirm: () => void;
        variant?: "primary" | "danger";
    }>({
        isOpen: false,
        title: "",
        message: "",
        confirmLabel: "",
        onConfirm: () => {},
    });

    const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
    const [exportingPdf, setExportingPdf] = useState(false);
    const [exportDashboard, setExportDashboard] = useState(true);
    const [exportPortfolio, setExportPortfolio] = useState(true);
    const [exportMovements, setExportMovements] = useState(true);

    const [dbClassifications, setDbClassifications] = useState<string[]>([]);
    const [dbInstitutions, setDbInstitutions] = useState<string[]>([]);
    const [dbProductTypes, setDbProductTypes] = useState<string[]>([]);
    const [dbAssets, setDbAssets] = useState<string[]>([]);
    const [dbIncomeCategories, setDbIncomeCategories] = useState<string[]>([]);
    const [dbExpenseCategories, setDbExpenseCategories] = useState<string[]>([]);

    const toast = useCallback((message: string) => {
        window.dispatchEvent(new CustomEvent("show-success-toast", { detail: { message } }));
    }, []);

    const showError = useCallback((message: string) => {
        setModalConfig({
            isOpen: true, title: t("settings.error"), message, confirmLabel: t("common.ok"), variant: "danger",
            onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
        });
    }, [t]);

    /** Everything fresh from the database; unsaved table edits are kept on top of it. */
    const fetchData = useCallback(async (quiet = false) => {
        if (!quiet) setLoading(true);
        setLoadFailed(false);
        try {
            const [dbData, settingsData, movementsResult] = await Promise.all([
                fetchNetWorth(),
                fetchSettingsData(),
                fetchMovementsData(),
            ]);
            const sorted = sortData(dbData);
            const draft = loadPendingData();
            setEditingRowIndex(null);
            setOriginal(sorted);
            setData(draft ? withEdits(sorted, draft) : sorted);
            setSettings(settingsData);
            setBudgets(movementsResult.budgets || []);
            setMovements(movementsResult.movements);
            const used = (type: string) => Array.from(new Set(movementsResult.movements.filter((m) => m.Type === type).map((m) => m.Category))).filter(Boolean);
            setDbIncomeCategories(used("Income"));
            setDbExpenseCategories(used("Expense"));
        } catch (e) {
            console.error(e);
            // An empty screen would invite a save over the real history: say it failed instead.
            setLoadFailed(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (data.length > 0) {
            setDbClassifications(Array.from(new Set(data.map((r) => r.Classification))).filter(Boolean));
            setDbInstitutions(Array.from(new Set(data.map((r) => r.Institution))).filter(Boolean));
            setDbProductTypes(
                Array.from(new Set(data.map((r) => r.ProductType || r.Asset))).filter(Boolean)
            );
            setDbAssets(Array.from(new Set(data.map((r) => r.Asset))).filter(Boolean));
        }
    }, [data]);

    useEffect(() => {
        void fetchData();
        // Rows added with the + are already in the database: read it again.
        const refresh = () => void fetchData(true);
        window.addEventListener("asset-added", refresh);
        window.addEventListener("movement-added", refresh);
        return () => {
            window.removeEventListener("asset-added", refresh);
            window.removeEventListener("movement-added", refresh);
        };
    }, [fetchData]);

    useEffect(() => {
        if (!loading && !loadFailed) savePendingData(pending);
    }, [pending, loading, loadFailed]);

    const dataRows: DataSectionRow[] = useMemo(() => {
        let result = data.map((row, originalIndex) => ({ row, originalIndex }));

        if (selectedClassifications.length > 0) {
            result = result.filter(({ row }) => selectedClassifications.includes(row.Classification));
        }
        if (selectedInstitutions.length > 0) {
            result = result.filter(({ row }) => selectedInstitutions.includes(row.Institution));
        }
        if (selectedProductTypes.length > 0) {
            result = result.filter(({ row }) => selectedProductTypes.includes(row.ProductType || row.Asset));
        }
        if (selectedAssets.length > 0) {
            result = result.filter(({ row }) => selectedAssets.includes(row.Asset));
        }

        if (sortConfig) {
            result.sort((a, b) => {
                let valA: string | number = a.row[sortConfig.key] ?? "";
                let valB: string | number = b.row[sortConfig.key] ?? "";
                if (sortConfig.key === "Date") {
                    valA = parseCustomDate(String(valA)).getTime();
                    valB = parseCustomDate(String(valB)).getTime();
                }
                if (typeof valA === "string") valA = valA.toLowerCase();
                if (typeof valB === "string") valB = valB.toLowerCase();
                if (valA < valB) return sortConfig.direction === "asc" ? -1 : 1;
                if (valA > valB) return sortConfig.direction === "asc" ? 1 : -1;
                return 0;
            });
        }

        return result;
    }, [data, selectedClassifications, selectedInstitutions, selectedProductTypes, selectedAssets, sortConfig]);

    const handleSort = (key: keyof AssetEntry) => {
        setSortConfig((prev) => {
            if (prev?.key === key) {
                return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
            }
            return { key, direction: "asc" };
        });
    };

    const saveSettingsSection = async (type: TagKind) => {
        const key = SETTINGS_KEY[type];
        const currentList = settings[key];
        const dbList =
            type === "classification"
                ? dbClassifications
                : type === "institution"
                  ? dbInstitutions
                  : type === "product"
                    ? dbProductTypes
                    : type === "asset"
                      ? dbAssets
                      : type === "income"
                        ? dbIncomeCategories
                        : dbExpenseCategories;

        const missing = dbList.filter((item) => !currentList.includes(item));
        if (missing.length > 0) {
            setModalConfig({
                isOpen: true,
                title: t("settings.cannotSave"),
                message: t("settings.missingInUse", { missing: missing.join(", ") }),
                confirmLabel: t("common.understood"),
                onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
            });
            return;
        }

        setSavingSettings({ type });
        try {
            if (type === "expense") {
                const activeBudgets = budgets.filter((b) => settings.expenseCategories.includes(b.Category));
                await replaceBudgetsData(activeBudgets);
                setBudgets(activeBudgets);
            }

            await Promise.all([
                saveCustomTags("classification", settings.classifications, dbClassifications),
                saveCustomTags("institution", settings.institutions, dbInstitutions),
                saveCustomTags("product_type", settings.productTypes, dbProductTypes),
                saveCustomTags("asset", settings.assets, dbAssets),
                saveCustomTags("income_category", settings.incomeCategories, dbIncomeCategories),
                saveCustomTags("expense_category", settings.expenseCategories, dbExpenseCategories),
            ]);

            const msgKey =
                type === "institution"
                    ? "settings.institutionsSaved"
                    : type === "product"
                      ? "settings.productTypesSaved"
                      : type === "asset"
                        ? "settings.assetsSaved"
                        : type === "income"
                          ? "settings.incomeSaved"
                          : type === "expense"
                            ? "settings.expensesSaved"
                            : "settings.classificationsSaved";
            toast(t(msgKey));
        } catch (e) {
            console.error(e);
            showError(t("settings.saveError"));
        } finally {
            setSavingSettings({ type: null });
        }
    };

    const applyTagList = (kind: TagKind, updater: (list: string[]) => string[]) => {
        const key = SETTINGS_KEY[kind];
        setSettings((prev) => ({
            ...prev,
            [key]: updater(prev[key]).sort((a, b) => a.localeCompare(b)),
        }));
    };

    /**
     * Rename a tag, or merge it into another one: a single update in the database for every row that uses it,
     * never a rewrite of the history. One at a time; the menus are locked while it runs.
     */
    const renameTag = async (kind: TagKind, from: string, newName: string, doneKey = "settings.tagRenamed") => {
        const to = newName.trim();
        if (!to || to === from || renaming) return;
        const key = SETTINGS_KEY[kind];
        const newList = Array.from(new Set(settings[key].map((x) => (x === from ? to : x))));
        setRenaming(true);
        try {
            if (kind === "income" || kind === "expense") {
                await renameMovementCategory(kind === "income" ? "Income" : "Expense", from, to);
                if (kind === "expense" && budgets.some((b) => b.Category === from)) {
                    const sum = budgets.filter((b) => b.Category === from || b.Category === to).reduce((a, b) => a + b.Budget, 0);
                    await replaceBudgetsData([...budgets.filter((b) => b.Category !== from && b.Category !== to), { Category: to, Budget: sum }]);
                }
            } else {
                await renameNetWorthField(DATA_COLUMN[kind], from, to);
                // Unsaved edits that still carry the old name follow the rename.
                const field = DATA_FIELD[kind];
                const swap = (r: AssetEntry) => (r[field] === from ? { ...r, [field]: to } : r);
                const edited = Object.fromEntries(Object.entries(pending.edited).map(([id, r]) => [id, swap(r)]));
                savePendingData({ ...pending, edited });
            }
            const inUse = { classification: dbClassifications, institution: dbInstitutions, product: dbProductTypes, asset: dbAssets, income: dbIncomeCategories, expense: dbExpenseCategories }[kind];
            await saveCustomTags(TAG_SAVE_TYPE[kind], newList, inUse.includes(from) ? [...inUse, to] : inUse);
            toast(t(doneKey));
        } catch (e) {
            console.error(e);
            showError(t("settings.saveError"));
        } finally {
            await fetchData(true);
            setRenaming(false);
        }
    };

    const mergeTag = (kind: TagKind, from: string, into: string) => {
        setModalConfig({
            isOpen: true,
            title: t("settings.merge"),
            message: t("settings.mergeConfirm", { from, into }),
            confirmLabel: t("settings.merge"),
            variant: "danger",
            onConfirm: () => {
                setModalConfig((prev) => ({ ...prev, isOpen: false }));
                void renameTag(kind, from, into, "settings.tagMerged");
            },
        });
    };

    const addTag = (kind: TagKind, value: string, clear: () => void) => {
        if (!value) return;
        const key = SETTINGS_KEY[kind];
        if (settings[key].includes(value)) return;
        applyTagList(kind, (list) => [...list, value]);
        clear();
    };

    const removeTag = (kind: TagKind, name: string, inUse: boolean, messageKey: string) => {
        if (inUse) {
            setModalConfig({
                isOpen: true,
                title: t("settings.cannotDelete"),
                message: t(messageKey, { name }),
                confirmLabel: t("common.understood"),
                onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
            });
            return;
        }
        applyTagList(kind, (list) => list.filter((x) => x !== name));
    };

    const handleDataChange = (originalIndex: number, field: keyof AssetEntry, value: string | number) => {
        setData((prev) => {
            const next = [...prev];
            if (field === "Value") {
                next[originalIndex] = withOwnAmount(next[originalIndex], Number(value));
            } else {
                next[originalIndex] = { ...next[originalIndex], [field]: String(value) };
            }
            return next;
        });
    };

    const startEdit = (index: number | null) => {
        beforeEditRef.current = index == null ? null : data[index];
        setEditingRowIndex(index);
    };

    /** The X: the row goes back to what it was when the pencil was clicked. */
    const cancelEdit = () => {
        const before = beforeEditRef.current;
        if (before) setData((prev) => prev.map((r) => (r.Id === before.Id ? before : r)));
        startEdit(null);
    };

    const saveBudgets = async () => {
        setSavingSettings({ type: "budget" });
        try {
            await replaceBudgetsData(budgets);
            toast(t("settings.goalsSaved"));
        } catch (e) {
            console.error(e);
            showError(t("settings.saveError"));
        } finally {
            setSavingSettings({ type: null });
        }
    };

    const executeSave = async () => {
        setSaving(true);
        try {
            await applyNetWorth({ upsert: Object.values(pending.edited), remove: pending.removed });
            clearPendingData();
            setOriginal(data);
            startEdit(null);
            window.dispatchEvent(new CustomEvent("pending-saved"));
            toast(t("settings.dbSaved"));
        } catch (e) {
            console.error(e);
            showError(t("settings.saveError"));
        } finally {
            setSaving(false);
        }
    };

    const saveDatabase = () => {
        if (!data || data.length === 0) {
            setModalConfig({
                isOpen: true,
                title: t("settings.attention"),
                message: t("settings.emptyDbWarning"),
                confirmLabel: t("common.understood"),
                onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
                variant: "primary",
            });
            return;
        }

        setModalConfig({
            isOpen: true,
            title: t("settings.saveChangesConfirm"),
            message: t("settings.saveConfirmMessage", { changed: Object.keys(pending.edited).length, removed: pending.removed.length }),
            confirmLabel: t("common.save"),
            variant: "primary",
            onConfirm: () => {
                setModalConfig((prev) => ({ ...prev, isOpen: false }));
                void executeSave();
            },
        });
    };

    const showPreview = () => {
        const stats = { removed: pending.removed.length, changed: Object.keys(pending.edited).length, count: data.length };
        setModalConfig({
            isOpen: true,
            title: t("settings.previewTitle"),
            message: t("settings.previewMessage", stats),
            confirmLabel: t("common.save"),
            variant: "primary",
            onConfirm: () => {
                setModalConfig((prev) => ({ ...prev, isOpen: false }));
                void executeSave();
            },
        });
    };

    const deleteRow = (originalIndex: number) => {
        setModalConfig({
            isOpen: true,
            title: t("settings.deleteRecord"),
            message: t("settings.deleteConfirm"),
            confirmLabel: t("common.delete"),
            variant: "danger",
            onConfirm: () => {
                startEdit(null);
                setData((prev) => prev.filter((_, i) => i !== originalIndex));
                setModalConfig((prev) => ({ ...prev, isOpen: false }));
            },
        });
    };

    const onCopyEqualSplit = () => {
        const cats = settings.expenseCategories || [];
        if (cats.length === 0) return;
        const total = cats.reduce((acc, c) => acc + (budgets.find((b) => b.Category === c)?.Budget || 0), 0);
        if (total > 0) {
            const each = Math.round(total / cats.length);
            setBudgets(cats.map((c) => ({ Category: c, Budget: each })));
        } else {
            setBudgets(cats.map((c) => ({ Category: c, Budget: 0 })));
        }
    };

    const onClearGoals = () => {
        setBudgets((settings.expenseCategories || []).map((c) => ({ Category: c, Budget: 0 })));
    };

    const parseImportRows = async (file: File): Promise<AssetEntry[]> => {
        const ext = file.name.split(".").pop()?.toLowerCase() || "";
        if (ext === "json") {
            const result = parsePortfolioCsv(await file.text());
            if (!result.ok) throw new Error(result.error);
            return result.rows;
        }
        if (ext === "csv") {
            const result = parsePortfolioCsv(await file.text());
            if (!result.ok) throw new Error(result.error);
            return result.rows;
        }
        if (ext === "xlsx" || ext === "xls") {
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            const csv = XLSX.utils.sheet_to_csv(sheet);
            const result = parsePortfolioCsv(csv);
            if (!result.ok) throw new Error(result.error);
            return result.rows;
        }
        throw new Error(t("settings.importErrorUnsupportedType"));
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        setImporting(true);
        try {
            if (/\.json$/i.test(file.name)) {
                let json: unknown = null;
                try { json = JSON.parse(await file.text()); } catch { /* reported by the reader below */ }
                const backup = parseBackup(json);
                if (backup) return askRestore(backup);
            }
            const { rows, missing } = priceRows(await parseImportRows(file), rates);
            if (missing.length) throw new Error(t("entry.errRate", { c: missing.map((c) => t(`currency.name.${c}`)).join(", ") }));
            setImportReviewData(
                rows.map((r, i) => ({
                    id: `import-${i}-${Math.random().toString(36).slice(2, 6)}`,
                    Date: r.Date,
                    Description: "",
                    Category: "",
                    Classification: r.Classification,
                    Institution: r.Institution,
                    ProductType: r.ProductType,
                    Asset: r.Asset,
                    Value: r.Value,
                    ValueCurve: r.ValueCurve ?? null,
                    source: r,
                }))
            );
            setImportReviewOpen(true);
        } catch (err) {
            console.error(err);
            setModalConfig({
                isOpen: true,
                title: t("settings.error"),
                message: err instanceof Error ? err.message : t("settings.importError"),
                confirmLabel: t("common.ok"),
                onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
                variant: "danger",
            });
        } finally {
            setImporting(false);
        }
    };

    const handleConfirmImport = async (processedRows: ProcessedRow[], mode: WriteMode) => {
        setImporting(true);
        try {
            await saveNetWorthRows(processedRows.map((r) => ({
                Date: r.Date,
                Classification: r.Classification || "",
                Institution: r.Institution || "",
                ProductType: r.ProductType || "",
                Asset: r.Asset || "",
                Value: r.Value,
                ValueCurve: r.ValueCurve ?? null,
                ...(r.source?.Currency ? { Currency: r.source.Currency, ValueLocal: r.source.ValueLocal && r.source.Value ? Math.round(r.source.ValueLocal * (r.Value / r.source.Value) * 100) / 100 : null } : {}),
                ...(r.source?.Country ? { Country: r.source.Country } : {}),
            })), mode);
            setImportReviewOpen(false);
            toast(t("settings.importSuccess"));
            window.dispatchEvent(new CustomEvent("asset-added"));
        } catch (err) {
            console.error(err);
            showError(t("settings.importError"));
        } finally {
            setImporting(false);
        }
    };

    const fileDay = () => new Date().toISOString().slice(0, 10);

    const onBackupJson = async () => {
        try {
            const backup = await readBackup();
            downloadJson(backup, `fintrack-backup-${fileDay()}.json`);
            toast(t("settings.backupDone"));
        } catch (e) {
            console.error(e);
            showError(t("settings.backupError"));
        }
    };

    /** A backup file replaces everything, so it asks first and keeps a copy of what is there now. */
    const askRestore = (backup: Backup) => {
        const n = (k: keyof Backup["tables"]) => backup.tables[k]?.length ?? 0;
        const when = backup.exportedAt ? new Date(backup.exportedAt).toLocaleDateString(locale) : "?";
        setModalConfig({
            isOpen: true,
            title: t("settings.restoreTitle"),
            message: t("settings.restoreMessage", { when, worth: n("net_worth"), moves: n("movements"), goals: n("budgets"), plan: t(n("plan_settings") ? "settings.restorePlanYes" : "settings.restorePlanNo") }),
            confirmLabel: t("settings.restoreConfirm"),
            variant: "danger",
            onConfirm: () => {
                setModalConfig((prev) => ({ ...prev, isOpen: false }));
                void (async () => {
                    setImporting(true);
                    try {
                        downloadJson(await readBackup(), `fintrack-antes-de-restaurar-${fileDay()}.json`);
                        await restoreBackup(backup);
                        clearPendingData();
                        toast(t("settings.restoreDone"));
                        window.dispatchEvent(new CustomEvent("asset-added"));
                    } catch (e) {
                        console.error(e);
                        showError(t("settings.restoreError"));
                    } finally {
                        setImporting(false);
                    }
                })();
            },
        });
    };

    const downloadFile = (format: "csv" | "xlsx") => {
        if (dataRows.length === 0) return;
        const exportData = dataRows.map(({ row }) => ({
            Date: row.Date,
            Classification: row.Classification,
            Institution: row.Institution,
            ProductType: row.ProductType,
            Asset: row.Asset,
            Value: row.Value,
            ValueCurve: row.ValueCurve ?? "",
            Currency: row.Currency ?? "BRL",
            Country: row.Country ?? "BR",
            ValueLocal: row.ValueLocal ?? "",
        }));
        const filename = `fintrack-data-${new Date().toISOString().slice(0, 10)}`;
        if (format === "csv") {
            const csv = Papa.unparse(exportData);
            const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `${filename}.csv`;
            link.click();
            URL.revokeObjectURL(link.href);
        } else {
            const worksheet = XLSX.utils.json_to_sheet(exportData);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Data");
            XLSX.writeFile(workbook, `${filename}.xlsx`);
        }
    };

    const captureRouteAsImage = async (route: string) => {
        const { toPng } = await import("html-to-image");
        return await new Promise<{ imgData: string; width: number; height: number }>((resolve, reject) => {
            const iframe = document.createElement("iframe");
            // The site lives under /fin-dash-wkkai when published; without it the export captured a "not found" page.
            // #all asks the Net Worth page to show every tab and open every class.
            iframe.src = `${process.env.NODE_ENV === "production" ? "/fin-dash-wkkai" : ""}${route}${route === "/portfolio" ? "#all" : ""}`;
            iframe.style.position = "fixed";
            iframe.style.left = "-99999px";
            iframe.style.top = "0";
            iframe.style.width = "1440px";
            iframe.style.height = "2400px";
            iframe.style.opacity = "0";
            iframe.style.pointerEvents = "none";

            const cleanUp = () => {
                if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            };

            iframe.onload = async () => {
                try {
                    const doc = iframe.contentDocument;
                    if (!doc) throw new Error("Failed to access iframe document");
                    await new Promise((r) => setTimeout(r, 1200));

                    const currentOrigin = window.location.origin;
                    Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).forEach((linkEl) => {
                        const href = (linkEl as HTMLLinkElement).href || "";
                        if (!href) return;
                        let isCrossOrigin = false;
                        try {
                            const parsed = new URL(href, currentOrigin);
                            isCrossOrigin = parsed.origin !== currentOrigin;
                        } catch {
                            isCrossOrigin = false;
                        }
                        if (isCrossOrigin) linkEl.remove();
                    });

                    const fonts = (doc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
                    if (fonts?.ready) await fonts.ready;

                    doc.querySelectorAll(".material-symbols-outlined").forEach((el) => {
                        const iconEl = el as HTMLElement;
                        iconEl.textContent = "";
                        iconEl.style.fontSize = "0";
                        iconEl.style.lineHeight = "0";
                    });

                    const target = doc.body as HTMLElement;
                    const width = Math.max(doc.documentElement.scrollWidth, doc.body.scrollWidth, 1440);
                    const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight, 1200);
                    const pageBg = doc.defaultView
                        ? doc.defaultView.getComputedStyle(doc.body).backgroundColor
                        : "#ffffff";

                    const imgData = await toPng(target, {
                        cacheBust: true,
                        pixelRatio: 2,
                        backgroundColor: pageBg,
                        width,
                        height,
                    });
                    resolve({ imgData, width, height });
                } catch (err) {
                    reject(err);
                } finally {
                    cleanUp();
                }
            };

            iframe.onerror = () => {
                cleanUp();
                reject(new Error(`Failed loading route: ${route}`));
            };

            document.body.appendChild(iframe);
        });
    };

    const exportSelectedTabsAsPdf = async () => {
        const selectedRoutes: string[] = [];
        if (exportDashboard) selectedRoutes.push("/");
        if (exportPortfolio) selectedRoutes.push("/portfolio");
        if (exportMovements) selectedRoutes.push("/movements");
        if (!selectedRoutes.length) return;

        setExportingPdf(true);
        try {
            const { jsPDF } = await import("jspdf");
            const pdf = new jsPDF("p", "pt", "a4");
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const margin = 24;
            const printableWidth = pageWidth - margin * 2;
            const printableHeight = pageHeight - margin * 2;

            for (let i = 0; i < selectedRoutes.length; i++) {
                const capture = await captureRouteAsImage(selectedRoutes[i]);
                if (i > 0) pdf.addPage();
                const ratio = Math.min(printableWidth / capture.width, printableHeight / capture.height);
                const renderWidth = capture.width * ratio;
                const renderHeight = capture.height * ratio;
                const x = (pageWidth - renderWidth) / 2;
                pdf.addImage(capture.imgData, "PNG", x, margin, renderWidth, renderHeight);
            }

            pdf.save(`fintrack-export-${new Date().toISOString().slice(0, 10)}.pdf`);
            setIsExportDialogOpen(false);
        } catch (e) {
            console.error(e);
            setModalConfig({
                isOpen: true,
                title: t("settings.error"),
                message: t("settings.exportPdfError"),
                confirmLabel: t("common.ok"),
                onConfirm: () => setModalConfig((prev) => ({ ...prev, isOpen: false })),
                variant: "danger",
            });
        } finally {
            setExportingPdf(false);
        }
    };

    if (loading) {
        return <SettingsSkeleton />;
    }

    if (loadFailed) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-20 px-6 text-center">
                <span className="material-symbols-outlined text-[40px] text-slate-400">cloud_off</span>
                <p className="text-base font-bold text-foreground">{t("settings.loadError")}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{t("settings.loadErrorHint")}</p>
                <button type="button" onClick={() => void fetchData()} className="mt-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">
                    {t("closing.retry")}
                </button>
            </div>
        );
    }

    return (
        <div className="w-full flex flex-col gap-8 pb-20">
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-500">
                <h1 className="text-3xl font-bold text-foreground">{t("settings.title")}</h1>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-300 mt-1">{t("settings.subtitle")}</p>
            </div>

            <SettingsTabs active={activeTab} onChange={setActiveTab} />

            {activeTab === "tags" && (
                <div className="flex flex-col gap-6 animate-in fade-in duration-300">
                    <TagListEditor
                        title={t("settings.classifications")}
                        icon="category"
                        items={settings.classifications}
                        usedItems={dbClassifications}
                        search={searchClassification}
                        onSearchChange={setSearchClassification}
                        newValue={newClassification}
                        onNewValueChange={setNewClassification}
                        onAdd={() => addTag("classification", newClassification, () => setNewClassification(""))}
                        onRemove={(name) => removeTag("classification", name, dbClassifications.includes(name), "settings.classInUse")}
                        onRename={(oldName, newName) => void renameTag("classification", oldName, newName)}
                        onMerge={(from, into) => mergeTag("classification", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "classification"}
                        onSave={() => void saveSettingsSection("classification")}
                        emptyHint={t("settings.classPlaceholder")}
                    />
                    <TagListEditor
                        title={t("settings.institutions")}
                        icon="account_balance"
                        items={settings.institutions}
                        usedItems={dbInstitutions}
                        search={searchInstitution}
                        onSearchChange={setSearchInstitution}
                        newValue={newInstitution}
                        onNewValueChange={setNewInstitution}
                        onAdd={() => addTag("institution", newInstitution, () => setNewInstitution(""))}
                        onRemove={(name) => removeTag("institution", name, dbInstitutions.includes(name), "settings.institutionInUse")}
                        onRename={(oldName, newName) => void renameTag("institution", oldName, newName)}
                        onMerge={(from, into) => mergeTag("institution", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "institution"}
                        onSave={() => void saveSettingsSection("institution")}
                        emptyHint={t("settings.institutionPlaceholder")}
                    />
                    <TagListEditor
                        title={t("settings.productTypes")}
                        icon="layers"
                        items={settings.productTypes}
                        usedItems={dbProductTypes}
                        search={searchProduct}
                        onSearchChange={setSearchProduct}
                        newValue={newProductType}
                        onNewValueChange={setNewProductType}
                        onAdd={() => addTag("product", newProductType, () => setNewProductType(""))}
                        onRemove={(name) => removeTag("product", name, dbProductTypes.includes(name), "settings.productInUse")}
                        onRename={(oldName, newName) => void renameTag("product", oldName, newName)}
                        onMerge={(from, into) => mergeTag("product", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "product"}
                        onSave={() => void saveSettingsSection("product")}
                        emptyHint={t("settings.productPlaceholder")}
                    />
                    <TagListEditor
                        title={t("settings.assetNameLabel")}
                        icon="savings"
                        items={settings.assets}
                        usedItems={dbAssets}
                        search={searchAsset}
                        onSearchChange={setSearchAsset}
                        newValue={newAsset}
                        onNewValueChange={setNewAsset}
                        onAdd={() => addTag("asset", newAsset, () => setNewAsset(""))}
                        onRemove={(name) => removeTag("asset", name, dbAssets.includes(name), "settings.assetInUse")}
                        onRename={(oldName, newName) => void renameTag("asset", oldName, newName)}
                        onMerge={(from, into) => mergeTag("asset", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "asset"}
                        onSave={() => void saveSettingsSection("asset")}
                        emptyHint={t("settings.assetNamePlaceholder")}
                    />
                    <TagListEditor
                        title={t("settings.incomeCategories")}
                        icon="trending_up"
                        items={settings.incomeCategories}
                        usedItems={dbIncomeCategories}
                        search={searchIncome}
                        onSearchChange={setSearchIncome}
                        newValue={newIncomeCategory}
                        onNewValueChange={setNewIncomeCategory}
                        onAdd={() => addTag("income", newIncomeCategory, () => setNewIncomeCategory(""))}
                        onRemove={(name) => removeTag("income", name, dbIncomeCategories.includes(name), "settings.categoryInUse")}
                        onRename={(oldName, newName) => void renameTag("income", oldName, newName)}
                        onMerge={(from, into) => mergeTag("income", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "income"}
                        onSave={() => void saveSettingsSection("income")}
                    />
                    <TagListEditor
                        title={t("settings.expenseCategories")}
                        icon="trending_down"
                        items={settings.expenseCategories}
                        usedItems={dbExpenseCategories}
                        search={searchExpense}
                        onSearchChange={setSearchExpense}
                        newValue={newExpenseCategory}
                        onNewValueChange={setNewExpenseCategory}
                        onAdd={() => addTag("expense", newExpenseCategory, () => setNewExpenseCategory(""))}
                        onRemove={(name) => removeTag("expense", name, dbExpenseCategories.includes(name), "settings.categoryInUse")}
                        onRename={(oldName, newName) => void renameTag("expense", oldName, newName)}
                        onMerge={(from, into) => mergeTag("expense", from, into)}
                        locked={renaming}
                        saving={savingSettings.type === "expense"}
                        onSave={() => void saveSettingsSection("expense")}
                    />
                </div>
            )}

            {activeTab === "budgets" && (
                <BudgetSource><BudgetsSection
                    expenseCategories={settings.expenseCategories}
                    budgets={budgets}
                    onBudgetsChange={setBudgets}
                    saving={savingSettings.type === "budget"}
                    onSave={() => void saveBudgets()}
                    onCopyEqualSplit={onCopyEqualSplit}
                    onClearGoals={onClearGoals}
                    onEnsureCategories={() => setActiveTab("tags")}
                /></BudgetSource>
            )}

            {activeTab === "data" && (
                <div className="flex flex-col gap-6">
                <DataHealth netWorth={original} movements={movements} />
                <DataSection
                    data={data}
                    rows={dataRows}
                    classifications={settings.classifications}
                    institutions={settings.institutions}
                    productTypes={settings.productTypes}
                    assets={settings.assets}
                    editingRowIndex={editingRowIndex}
                    onEditingRowIndexChange={startEdit}
                    onCancelEdit={cancelEdit}
                    onDataChange={handleDataChange}
                    sortConfig={sortConfig}
                    onSort={handleSort}
                    selectedClassifications={selectedClassifications}
                    selectedInstitutions={selectedInstitutions}
                    selectedProductTypes={selectedProductTypes}
                    selectedAssets={selectedAssets}
                    onToggleClassificationFilter={(v) =>
                        setSelectedClassifications((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))
                    }
                    onToggleInstitutionFilter={(v) =>
                        setSelectedInstitutions((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))
                    }
                    onToggleProductTypeFilter={(v) =>
                        setSelectedProductTypes((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))
                    }
                    onToggleAssetFilter={(v) =>
                        setSelectedAssets((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))
                    }
                    onClearClassificationFilters={() => setSelectedClassifications([])}
                    onClearInstitutionFilters={() => setSelectedInstitutions([])}
                    onClearProductTypeFilters={() => setSelectedProductTypes([])}
                    onClearAssetFilters={() => setSelectedAssets([])}
                    onDeleteRow={deleteRow}
                    onPreview={showPreview}
                    previewLabel={t("settings.previewChanges")}
                />
                </div>
            )}

            {activeTab === "import" && (
                <div className="flex flex-col gap-6">
                <ImportExportSection
                    onBackupJson={() => void onBackupJson()}
                    onDownloadCsv={() => downloadFile("csv")}
                    onDownloadXlsx={() => downloadFile("xlsx")}
                    onExportPdf={() => setIsExportDialogOpen(true)}
                    exportingPdf={exportingPdf}
                    onImportClick={() => fileInputRef.current?.click()}
                    importing={importing}
                    fileInputRef={fileInputRef}
                    onFileChange={(e) => void handleFileChange(e)}
                />
                <ChangeHistory />
                </div>
            )}

            {activeTab === "account" && <AccountSection email={user?.email ?? null} onSignOut={() => void signOut()} />}

            <StickySaveBar
                visible={hasUserEdited}
                message={t("settings.unsavedChanges")}
                saveLabel={saving ? t("settings.saving") : t("settings.saveChanges")}
                saving={saving}
                onSave={saveDatabase}
                previewLabel={t("settings.previewChanges")}
                onPreview={showPreview}
            />

            {isExportDialogOpen && (
                <Portal>
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div
                            className="absolute inset-0 bg-background/60 backdrop-blur-sm"
                            onClick={() => !exportingPdf && setIsExportDialogOpen(false)}
                        />
                        <div className="relative w-full max-w-md rounded-2xl bg-surface border border-border shadow-2xl p-6">
                            <h3 className="text-xl font-bold text-foreground mb-2">{t("settings.exportPdf")}</h3>
                            <p className="text-sm text-slate-700 dark:text-slate-300 mb-4">{t("settings.selectTabsToExport")}</p>
                            <div className="space-y-3 mb-6">
                                <label className="flex items-center gap-3 text-sm text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={exportDashboard}
                                        onChange={(e) => setExportDashboard(e.target.checked)}
                                        className="h-4 w-4 accent-primary"
                                    />
                                    {t("settings.exportDashboard")}
                                </label>
                                <label className="flex items-center gap-3 text-sm text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={exportPortfolio}
                                        onChange={(e) => setExportPortfolio(e.target.checked)}
                                        className="h-4 w-4 accent-primary"
                                    />
                                    {t("settings.exportPortfolio")}
                                </label>
                                <label className="flex items-center gap-3 text-sm text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={exportMovements}
                                        onChange={(e) => setExportMovements(e.target.checked)}
                                        className="h-4 w-4 accent-primary"
                                    />
                                    {t("settings.exportMovements")}
                                </label>
                            </div>
                            <div className="flex gap-3 justify-end">
                                <button
                                    type="button"
                                    onClick={() => setIsExportDialogOpen(false)}
                                    disabled={exportingPdf}
                                    className="px-4 py-2 rounded-lg text-sm font-bold text-foreground hover:bg-border transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    {t("common.cancel")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void exportSelectedTabsAsPdf()}
                                    disabled={exportingPdf || (!exportDashboard && !exportPortfolio && !exportMovements)}
                                    className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    {exportingPdf ? t("settings.exportingPdf") : t("settings.confirmExportPdf")}
                                </button>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}

            {importReviewOpen && (
                <DataReviewModal
                    type="patrimonio"
                    initialData={importReviewData}
                    onClose={() => setImportReviewOpen(false)}
                    onImport={(rows, mode) => handleConfirmImport(rows, mode)}
                    isImporting={importing}
                />
            )}

            <ConfirmModal
                isOpen={modalConfig.isOpen}
                title={modalConfig.title}
                message={modalConfig.message}
                confirmLabel={modalConfig.confirmLabel}
                variant={modalConfig.variant}
                onConfirm={modalConfig.onConfirm}
                onCancel={() => setModalConfig((prev) => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
}
