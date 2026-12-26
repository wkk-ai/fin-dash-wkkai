"use client";

/**
 * Tabs inside a page (same look as the Stocks tabs): one topic on screen at a time,
 * so no page turns into one long scroll. Changing tab never moves the page.
 */
export default function PageTabs<T extends string>({ tabs, value, onChange, label }: {
    tabs: { id: T; label: string; icon: string }[];
    value: T;
    onChange: (id: T) => void;
    label: string;
}) {
    return (
        <div className="overflow-x-auto -mx-1 px-1 [scrollbar-width:none]">
            <div role="tablist" aria-label={label} className="flex gap-1 sm:min-w-max border-b border-border">
                {tabs.map((tab) => {
                    const on = tab.id === value;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            onClick={() => onChange(tab.id)}
                            className={`flex flex-1 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-3 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-t-md ${on ? "text-primary border-primary" : "text-slate-500 dark:text-slate-400 border-transparent hover:text-foreground hover:border-border"}`}
                        >
                            <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                            {tab.label}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
