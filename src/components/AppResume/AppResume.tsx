"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const REFRESH_AFTER_HIDDEN_MS = 30_000;

export function AppResume() {
  const router = useRouter();

  useEffect(() => {
    let hiddenAt = 0;

    const refresh = () => {
      router.refresh();
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt && Date.now() - hiddenAt >= REFRESH_AFTER_HIDDEN_MS) {
        refresh();
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "MYDAYS_REFRESH") refresh();
    };

    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onMessage);
      if (process.env.NODE_ENV === "production") {
        void navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
      }
    }

    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onMessage);
      }
    };
  }, [router]);

  return null;
}

export async function clearAppPageCache(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  registration?.active?.postMessage("MYDAYS_CLEAR_PAGES");
  if ("caches" in window) {
    await caches.delete("mydays-pages-v1");
  }
}
