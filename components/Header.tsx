"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useState, useEffect, useRef } from "react";
import NewEntryModal from "./NewEntryModal";
import LanguageSelector from "./LanguageSelector";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "./AuthProvider";
import ValuationToggle from "./ValuationToggle";

export default function Header() {
    const { t } = useTranslation();
    const { user } = useAuth();
    const initials = (user?.email ?? "?").split("@")[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?";
    const pathname = usePathname();
    const { theme, setTheme } = useTheme();
    const [mounted, setMounted] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [entryStartAt, setEntryStartAt] = useState<"intent" | "ai" | "csv-portfolio">("intent");
    const [readerCsv, setReaderCsv] = useState<string | undefined>(undefined);
    const [isNavOpen, setIsNavOpen] = useState(false);
    const navMenuRef = useRef<HTMLDivElement>(null);

    const openEntry = (startAt: "intent" | "ai" = "intent") => {
        setEntryStartAt(startAt);
        setIsModalOpen(true);
    };

    useEffect(() => {
        setMounted(true);
    }, []);


    useEffect(() => {
        const openFromElsewhere = (e: Event) => {
            const detail = (e as CustomEvent<{ startAt?: "intent" | "ai" | "csv-portfolio"; csv?: string }>).detail;
            setReaderCsv(detail?.csv);
            setEntryStartAt(detail?.startAt ?? "intent");
            setIsModalOpen(true);
        };
        window.addEventListener("open-new-entry", openFromElsewhere);
        return () => window.removeEventListener("open-new-entry", openFromElsewhere);
    }, []);

    useEffect(() => {
        setIsNavOpen(false);
    }, [pathname]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
                setIsNavOpen(false);
            }
        };
        if (isNavOpen) {
            document.addEventListener("click", handleClickOutside);
        }
        return () => document.removeEventListener("click", handleClickOutside);
    }, [isNavOpen]);

    // The market/curve switch only changes the dashboard, portfolio and plan views.
    const cleanPath = (pathname || "/").replace(/\.html$/, "").replace(/\/+$/, "") || "/";
    const showValuation = cleanPath === "/" || cleanPath === "/index" || cleanPath === "/portfolio" || cleanPath === "/plan";

    const navLinks = [
        { name: t("nav.dashboard"), href: "/", icon: "home" },
        { name: t("nav.portfolio"), href: "/portfolio", icon: "account_balance_wallet" },
        { name: t("nav.movements"), href: "/movements", icon: "swap_horiz" },
        { name: t("nav.plan"), href: "/plan", icon: "flag" },
        { name: t("nav.closing"), href: "/import", icon: "document_scanner" },
        { name: t("nav.stocks"), href: "/stocks", icon: "candlestick_chart" },
        { name: t("nav.settings"), href: "/settings", icon: "settings" },
    ];
    // Phone bar has room for four: settings stays one tap away on the avatar.
    // Fechamento is one tap away in the + button, the plan on its dashboard card.
    const mobileLinks = navLinks.filter((l) => l.href !== "/settings" && l.href !== "/import" && l.href !== "/plan");

    return (
        <>
            <header className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between border-b border-border bg-surface/80 backdrop-blur-md px-4 sm:px-6 py-3 lg:px-10 w-full">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0 shrink-0">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
                        <span className="material-symbols-outlined text-2xl">grid_view</span>
                    </div>
                    <h2 className="text-slate-900 dark:text-white text-lg sm:text-xl font-bold leading-tight tracking-tight truncate hidden min-[480px]:block lg:hidden xl:block">
                        {t("app.name")}
                    </h2>
                </div>

                {/* Menu sits right after the logo, so its icons never move when the right side changes. */}
                <nav className="hidden lg:flex gap-1 text-sm font-medium ml-6 xl:ml-10">
                        {navLinks.map((link) => {
                            const isActive = cleanPath === link.href || (link.href === "/" && cleanPath === "/index");
                            return (
                                <Link
                                    key={link.name}
                                    href={link.href}
                                    aria-label={link.name}
                                    className={cn(
                                        "relative flex items-center px-2 min-[1800px]:px-4 py-2 transition-colors group outline-none",
                                        isActive
                                            ? "text-slate-900 dark:text-white"
                                            : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                    )}
                                >
                                    <div className="relative flex items-center gap-2 px-0.5 py-1">
                                        <span
                                            className={cn(
                                                "material-symbols-outlined text-[20px] transition-colors leading-none select-none",
                                                isActive ? "text-primary" : ""
                                            )}
                                        >
                                            {link.icon}
                                        </span>
                                        {/* Names need ~1800px. Below that every tab is an icon (same place on every page) and the name shows on hover. */}
                                        <span className="whitespace-nowrap select-none hidden min-[1800px]:inline font-semibold">
                                            {link.name}
                                        </span>
                                        {isActive && (
                                            <span className="absolute -bottom-2.5 left-0 right-0 h-[2.5px] rounded-full bg-primary shadow-[0_0_10px_2px_rgba(59,130,246,0.6)]" />
                                        )}
                                    </div>
                                    <span
                                        role="tooltip"
                                        className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 mt-1.5 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs font-semibold text-white shadow-lg opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100 min-[1800px]:hidden z-50"
                                    >
                                        {link.name}
                                    </span>
                                </Link>
                            );
                        })}
                </nav>

                <div className="flex flex-1 justify-end items-center gap-2 lg:gap-4 min-w-0">
                    <div className="flex items-center gap-2 sm:gap-3">
                        {/* Only the dashboard and portfolio use it; elsewhere its space is kept so nothing shifts. */}
                        <div className={cn(!showValuation && "invisible")} aria-hidden={!showValuation}>
                            <ValuationToggle />
                        </div>

                        <button
                            onClick={() => openEntry("ai")}
                            title={t("nav.aiImport")}
                            className="flex items-center gap-2 rounded-lg border border-primary/50 bg-primary/10 px-2.5 2xl:px-4 py-2 text-sm font-bold text-primary shadow-lg shadow-primary/10 hover:bg-primary/20 transition-all cursor-pointer"
                            aria-label={t("nav.aiImport")}
                        >
                            <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
                            <span className="truncate hidden 2xl:inline">{t("nav.aiImport")}</span>
                        </button>

                        <button
                            onClick={() => openEntry("intent")}
                            title={t("nav.newEntry")}
                            aria-label={t("nav.newEntry")}
                            className="hidden sm:flex items-center gap-2 rounded-lg bg-primary px-2.5 xl:px-4 py-2 text-sm font-bold text-white shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[20px]">add</span>
                            <span className="truncate hidden xl:inline">{t("nav.newEntry")}</span>
                        </button>

                        <button
                            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-border text-foreground hover:text-primary transition-colors cursor-pointer"
                            aria-label="Theme"
                        >
                            {mounted && theme === "dark" ? (
                                <span className="material-symbols-outlined">light_mode</span>
                            ) : (
                                <span className="material-symbols-outlined">dark_mode</span>
                            )}
                        </button>

                        <div className="hidden sm:block">
                            <LanguageSelector />
                        </div>

                        <Link
                            href="/settings"
                            title={user?.email ?? ""}
                            aria-label={user?.email ?? t("nav.settings")}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-border bg-primary/15 text-primary text-sm font-bold uppercase"
                        >
                            {initials}
                        </Link>
                    </div>
                </div>
            </header>

            {/* Bottom Navigation for Mobile */}
            <nav 
                className="lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-between bg-surface border-t border-border px-4 pt-2 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 8px)' }}
            >
                {mobileLinks.slice(0, 2).map((link) => {
                    const isActive = pathname === link.href;
                    return (
                        <Link key={link.name} href={link.href} className={cn("flex flex-col items-center p-2 min-w-[60px]", isActive ? "text-primary" : "text-slate-500 dark:text-slate-400")}>
                            <span className={cn("material-symbols-outlined text-[24px] mb-1", isActive && "font-bold")}>{link.icon}</span>
                            <span className="text-[10px] font-medium leading-none">{link.name}</span>
                        </Link>
                    );
                })}
                
                {/* Spacer for FAB */}
                <div className="w-[60px]"></div>

                {mobileLinks.slice(2, 4).map((link) => {
                    const isActive = pathname === link.href;
                    return (
                        <Link key={link.name} href={link.href} className={cn("flex flex-col items-center p-2 min-w-[60px]", isActive ? "text-primary" : "text-slate-500 dark:text-slate-400")}>
                            <span className={cn("material-symbols-outlined text-[24px] mb-1", isActive && "font-bold")}>{link.icon}</span>
                            <span className="text-[10px] font-medium leading-none">{link.name}</span>
                        </Link>
                    );
                })}

                {/* FAB — long-press opens AI */}
                <button
                    onClick={() => openEntry("intent")}
                    onContextMenu={(e) => {
                        e.preventDefault();
                        openEntry("ai");
                    }}
                    className="absolute -top-5 left-1/2 -translate-x-1/2 flex items-center justify-center size-14 rounded-full bg-primary text-white shadow-[0_4px_14px_rgba(59,130,246,0.5)] border-4 border-surface outline-none transition-transform active:scale-95"
                    aria-label={t("nav.newEntry") || "Nova Entrada"}
                >
                    <span className="material-symbols-outlined text-3xl">add</span>
                </button>
            </nav>

            {isModalOpen && (
                <NewEntryModal
                    startAt={entryStartAt}
                    initialCsv={readerCsv}
                    onClose={() => {
                        setIsModalOpen(false);
                        setEntryStartAt("intent");
                        setReaderCsv(undefined);
                    }}
                />
            )}
        </>
    );
}
