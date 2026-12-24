"use client";

import { useEffect } from "react";
import { useTranslation } from "@/lib/i18n";

export default function DocumentTitle() {
    const { t, locale } = useTranslation();
    useEffect(() => {
        document.title = t("app.name");
        // Screen readers and number formats follow the chosen language.
        document.documentElement.lang = locale;
    }, [t, locale]);
    return null;
}
