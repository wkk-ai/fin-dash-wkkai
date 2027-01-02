"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useState, useEffect, useRef } from "react";
import NewEntryModal from "./NewEntryModal";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { useLanguage, type LangCode } from "@/lib/language-context";
import { useAuth } from "./AuthProvider";
import ValuationToggle from "./ValuationToggle";
import CurrencyToggle, { HideValuesButton } from "./CurrencyToggle";
import { ReaisOnly } from "@/lib/currency-context";

type StartAt = "intent" | "ai" | "update" | "csv-portfolio";

/**
 * Five places and one "+" button. Everything that is a setting (closing the month, theme, language, account)
 * lives in the account menu, so the bar stays the same on every page.
 */
export default function Header() {
    const { t } = useTranslation();
    const { user, signOut } = useAuth();
    const { lang, setLang, langs } = useLanguage();
    const initials = (user?.email ?? "?").split("@")[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?";
    const pathname = usePathname();
    const { theme, setTheme } = useTheme();
    const [mounted, setMounted] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [entryStartAt, setEntryStartAt] = useState<StartAt>("intent");
    const [readerCsv, setReaderCsv] = useState<string | undefined>(undefined);
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        const openFromElsewhere = (e: Event) => {
            const detail = (e as CustomEvent<{ startAt?: StartAt; csv?: string }>).detail;
            setReaderCsv(detail?.csv);
            setEntryStartAt(detail?.startAt ?? "intent");
            setIsModalOpen(true);
        };
        window.addEventListener("open-new-entry", openFromElsewhere);
        return () => window.removeEventListener("open-new-entry", openFromElsewhere);
    }, []);

    useEffect(() => {
        setMenuOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (!menuOpen) return;
        const outside = (e: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
        };
        const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
        document.addEventListener("click", outside);
        document.addEventListener("keydown", esc);
        return () => {
            document.removeEventListener("click", outside);
            document.removeEventListener("keydown", esc);
        };
    }, [menuOpen]);

    // The market/curve switch only changes the pages that show net worth.
    const cleanPath = (pathname || "/").replace(/\.html$/, "").replace(/\/+$/, "") || "/";
    const showValuation = cleanPath === "/" || cleanPath === "/index" || cleanPath === "/portfolio" || cleanPath === "/plan";
    const isActive = (href: string) => cleanPath === href || (href === "/" && cleanPath === "/index");

    const navLinks = [
        { name: t("nav.dashboard"), href: "/", icon: "home" },
        { name: t("nav.portfolio"), href: "/portfolio", icon: "account_balance_wallet" },
        { name: t("nav.movements"), href: "/movements", icon: "swap_horiz" },
        { name: t("nav.plan"), href: "/plan", icon: "flag" },
        { name: t("nav.stocks"), href: "/stocks", icon: "candlestick_chart" },
    ];
    // The phone bar holds four places around the "+"; stocks sit in the account menu.
    const mobileLinks = navLinks.slice(0, 4);
    const menuLinks = [
        { name: t("nav.closing"), href: "/import", icon: "event_available", phoneOnly: false },
        { name: t("nav.stocks"), href: "/stocks", icon: "candlestick_chart", phoneOnly: true },
        { name: t("nav.settings"), href: "/settings", icon: "settings", phoneOnly: false },
    ];
    const dark = mounted && theme === "dark";
    const itemClass = "flex w-full items-center gap-3 px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-border/60 transition-colors cursor-pointer";

    return (
        <>
            <header className="print:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between border-b border-border bg-surface/80 backdrop-blur-md px-4 sm:px-6 py-3 lg:px-10 w-full">
                <Link href="/" className="hidden min-[420px]:flex items-center gap-3 sm:gap-4 min-w-0 shrink-0" aria-label={t("app.name")}>
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
                        <span className="material-symbols-outlined text-2xl">grid_view</span>
                    </span>
                    <span className="text-slate-900 dark:text-white text-lg sm:text-xl font-bold leading-tight tracking-tight truncate hidden md:block">
                        {t("app.name")}
                    </span>
                </Link>

                {/* Menu sits right after the logo, so it never moves when the right side changes. */}
                <nav className="hidden lg:flex gap-1 text-sm font-medium ml-6 min-[1440px]:ml-10">
                    {navLinks.map((link) => {
                        const active = isActive(link.href);
                        return (
                            <Link
                                key={link.href}
                                href={link.href}
                                aria-label={link.name}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                    "relative flex items-center px-2 min-[1440px]:px-3 py-2 transition-colors group outline-none",
                                    active ? "text-slate-900 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                )}
                            >
                                <span className="relative flex items-center gap-2 px-0.5 py-1">
                                    <span className={cn("material-symbols-outlined text-[20px] leading-none select-none", active && "text-primary")}>{link.icon}</span>
                                    {/* Five tabs fit with their names from 1280px; below that the name shows on hover. */}
                                    <span className="whitespace-nowrap select-none hidden xl:inline font-semibold">{link.name}</span>
                                    {active && <span className="absolute -bottom-2.5 left-0 right-0 h-[2.5px] rounded-full bg-primary" />}
                                </span>
                                <span
                                    role="tooltip"
                                    className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 mt-1.5 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs font-semibold text-white shadow-lg opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100 xl:hidden z-50"
                                >
                                    {link.name}
                                </span>
                            </Link>
                        );
                    })}
                </nav>

                <div className="flex flex-1 justify-end items-center gap-2 sm:gap-3 min-w-0">
                    {/* Pages that do not use it keep its space, so nothing shifts. */}
                    <div className={cn(!showValuation && "invisible")} aria-hidden={!showValuation}>
                        <ValuationToggle />
                    </div>
                    <CurrencyToggle />
                    <HideValuesButton />

                    <button
                        onClick={() => { setEntryStartAt("intent"); setIsModalOpen(true); }}
                        aria-label={t("nav.newEntry")}
                        className="group relative hidden lg:flex items-center gap-2 rounded-lg bg-primary px-2.5 min-[1440px]:px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-primary/90 transition-colors cursor-pointer"
                    >
                        <span className="material-symbols-outlined text-[20px]">add</span>
                        <span className="truncate hidden min-[1440px]:inline">{t("nav.newEntry")}</span>
                        <span role="tooltip" className="pointer-events-none absolute top-full right-0 mt-1.5 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs font-semibold text-white shadow-lg opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100 min-[1440px]:hidden z-50">
                            {t("nav.newEntry")}
                        </span>
                    </button>

                    <div className="relative" ref={menuRef}>
                        <button
                            type="button"
                            onClick={() => setMenuOpen((o) => !o)}
                            aria-label={t("nav.account")}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            className="flex h-10 shrink-0 items-center gap-1 rounded-full border-2 border-border bg-primary/15 pl-3 pr-1.5 text-primary text-sm font-bold uppercase cursor-pointer hover:border-primary/50 transition-colors"
                        >
                            {initials}
                            <span className="material-symbols-outlined text-[18px] text-slate-500">expand_more</span>
                        </button>
                        {menuOpen && (
                            <div role="menu" className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-border bg-surface shadow-xl py-2 z-50">
                                <p className="px-4 pb-2 text-xs text-slate-500 truncate">{user?.email}</p>
                                {menuLinks.map((l) => (
                                    <Link key={l.href} href={l.href} role="menuitem" className={cn(itemClass, l.phoneOnly && "lg:hidden", isActive(l.href) && "text-primary")}>
                                        <span className="material-symbols-outlined text-[20px] text-slate-500">{l.icon}</span>
                                        {l.name}
                                    </Link>
                                ))}
                                <div className="my-2 h-px bg-border" />
                                <button type="button" role="menuitem" className={itemClass} onClick={() => setTheme(dark ? "light" : "dark")}>
                                    <span className="material-symbols-outlined text-[20px] text-slate-500">{dark ? "light_mode" : "dark_mode"}</span>
                                    {dark ? t("nav.themeLight") : t("nav.themeDark")}
                                </button>
                                <div className="flex items-center gap-3 px-4 py-2">
                                    <span className="material-symbols-outlined text-[20px] text-slate-500">language</span>
                                    <div className="flex gap-1.5" role="group" aria-label={t("nav.selectLanguage")}>
                                        {langs.map(({ code, flag }) => (
                                            <button
                                                key={code}
                                                type="button"
                                                onClick={() => setLang(code as LangCode)}
                                                aria-label={code}
                                                aria-pressed={lang === code}
                                                className={cn("flex size-9 items-center justify-center rounded-lg text-xl cursor-pointer border", lang === code ? "border-primary bg-primary/10" : "border-transparent hover:bg-border/60")}
                                            >
                                                {flag}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="my-2 h-px bg-border" />
                                <button type="button" role="menuitem" className={cn(itemClass, "text-red-600 dark:text-red-400")} onClick={() => void signOut()}>
                                    <span className="material-symbols-outlined text-[20px]">logout</span>
                                    {t("settings.accountSignOut")}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </header>

            {/* Phone: four places around the "+" */}
            <nav
                className="print:hidden lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-between bg-surface border-t border-border px-2 pt-2 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]"
                style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 8px)" }}
            >
                {[mobileLinks.slice(0, 2), mobileLinks.slice(2, 4)].map((group, gi) => (
                    <div key={gi} className={cn("flex flex-1 justify-around", gi === 0 ? "pr-9" : "pl-9")}>
                        {group.map((link) => {
                            const active = isActive(link.href);
                            return (
                                <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined} className={cn("flex flex-col items-center p-2 min-w-[64px]", active ? "text-primary" : "text-slate-500 dark:text-slate-400")}>
                                    <span className="material-symbols-outlined text-[24px] mb-1">{link.icon}</span>
                                    <span className={cn("text-[11px] leading-none", active ? "font-bold" : "font-medium")}>{link.name}</span>
                                </Link>
                            );
                        })}
                    </div>
                ))}
                <button
                    onClick={() => { setEntryStartAt("intent"); setIsModalOpen(true); }}
                    className="absolute -top-5 left-1/2 -translate-x-1/2 flex items-center justify-center size-14 rounded-full bg-primary text-white shadow-[0_4px_14px_rgba(59,130,246,0.5)] border-4 border-surface outline-none transition-transform active:scale-95"
                    aria-label={t("nav.newEntry")}
                >
                    <span className="material-symbols-outlined text-3xl">add</span>
                </button>
            </nav>

            {isModalOpen && (
                <ReaisOnly>
                <NewEntryModal
                    startAt={entryStartAt}
                    initialCsv={readerCsv}
                    onClose={() => {
                        setIsModalOpen(false);
                        setEntryStartAt("intent");
                        setReaderCsv(undefined);
                    }}
                />
                </ReaisOnly>
            )}
        </>
    );
}
