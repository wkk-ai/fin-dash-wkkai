"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { fetchStockFile } from "@/lib/stocks-data";
import "./stocks.css";

const BASE = (process.env.NODE_ENV === "production" ? "/fin-dash-wkkai" : "") + "/stocks/";

const TABS: { tab: string; href: string; icon: string; labelKey: string }[] = [
    { tab: "hoje", href: "#/", icon: "today", labelKey: "stocks.tabToday" },
    { tab: "mapa", href: "#/mapa", icon: "bubble_chart", labelKey: "stocks.tabMap" },
    { tab: "rankings", href: "#/rankings", icon: "leaderboard", labelKey: "stocks.tabRankings" },
    { tab: "dividendos", href: "#/dividendos", icon: "payments", labelKey: "stocks.tabDividends" },
    { tab: "setores", href: "#/setores", icon: "category", labelKey: "stocks.tabSectors" },
    { tab: "explorar", href: "#/explorar", icon: "table_rows", labelKey: "stocks.tabExplore" },
    { tab: "comparar", href: "#/comparar", icon: "compare_arrows", labelKey: "stocks.tabCompare" },
    { tab: "lista", href: "#/lista", icon: "star", labelKey: "stocks.tabList" },
    { tab: "metodo", href: "#/metodo", icon: "menu_book", labelKey: "stocks.tabMethod" },
];

type StocksWindow = Window & { __STOCKS_GET?: (name: string) => Promise<unknown>; __STOCKS_FAILED?: () => void; StocksApp?: { start: (el: HTMLElement, lang: string) => void; setLang: (lang: string) => void } };

/**
 * Ações: the stock screener. Its screens are drawn by the bundle in public/stocks/app.js
 * (source in stocks/src, data refreshed daily by pipeline/). This page gives it the
 * dashboard's shell (title, section tabs, market switch) and the way to read its private data.
 */
export default function StocksPage() {
    const { t, locale } = useTranslation();
    const ref = useRef<HTMLDivElement>(null);
    // The screener is drawn outside React: it reads the language when it starts and is told when it changes.
    const lang = useRef(locale);
    useEffect(() => {
        lang.current = locale;
        (window as StocksWindow).StocksApp?.setLang(locale);
    }, [locale]);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const w = window as StocksWindow;
        w.__STOCKS_GET = fetchStockFile;
        w.__STOCKS_FAILED = () => setFailed(true);
        const start = () => { if (ref.current && w.StocksApp) w.StocksApp.start(ref.current, lang.current); };
        // The screener moves between its screens with #hash links. Those history entries are created by the
        // browser, not by Next, so they carry no router state and the Back button from another page would not
        // return here. Copy this page's router state onto each of them.
        const routerState = window.history.state;
        const keepRouterState = () => {
            if (window.history.state == null && routerState) window.history.replaceState(routerState, "", window.location.href);
        };
        window.addEventListener("hashchange", keepRouterState);
        if (w.StocksApp) start();
        else {
            const s = document.createElement("script");
            s.src = `${BASE}app.js?v=${process.env.NEXT_PUBLIC_BUILD ?? ""}${attempt ? `&r=${attempt}` : ""}`;
            s.onload = start;
            s.onerror = () => setFailed(true);
            document.body.appendChild(s);
        }
        return () => window.removeEventListener("hashchange", keepRouterState);
    }, [attempt]);

    return (
        <div className="stocks flex flex-col">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h1 className="!text-2xl md:!text-3xl font-bold text-foreground !max-w-none">{t("stocks.title")}</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("stocks.subtitle")}</p>
                </div>
                <div
                    id="stk-mkt"
                    role="group"
                    aria-label={t("stocks.market")}
                    className="flex items-center self-start md:self-auto rounded-lg border border-border bg-border/40 p-0.5 text-xs sm:text-sm font-bold"
                >
                    <button type="button" data-mkt="BR">{t("stocks.marketBR")}</button>
                    <button type="button" data-mkt="US">{t("stocks.marketUS")}</button>
                    <button type="button" data-mkt="ALL">{t("stocks.marketAll")}</button>
                </div>
            </div>

            {/* Stays under the top bar while the page scrolls, so changing tab never moves the tabs away from the cursor. */}
            <div id="stk-navwrap" className="sticky top-[65px] lg:top-[73px] z-30 bg-background overflow-x-auto -mx-1 px-1 pt-2 mt-4 [scrollbar-width:none]">
                <nav id="stk-nav" aria-label={t("stocks.title")} className="flex gap-1 min-w-max border-b border-border">
                    {TABS.map((tab) => (
                        <a key={tab.tab} href={tab.href} data-tab={tab.tab}>
                            <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                            {t(tab.labelKey)}
                        </a>
                    ))}
                </nav>
            </div>

            {failed && (
                <div className="mt-8 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-foreground">{t("stocks.failed")}</p>
                    <button type="button" onClick={() => { setFailed(false); setAttempt((a) => a + 1); }} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white cursor-pointer">{t("closing.retry")}</button>
                </div>
            )}
            <div id="stocks-app" ref={ref} className="mt-8 min-h-[calc(100vh-170px)]" />

            <p className="mt-10 text-xs text-slate-500 dark:text-slate-400 max-w-3xl">
                {t("stocks.disclaimer")} <span id="stk-stamp" />
            </p>
        </div>
    );
}
