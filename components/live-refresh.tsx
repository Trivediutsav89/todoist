"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

interface LiveRefreshProps {
  intervalMs?: number;
}

export function LiveRefresh({ intervalMs = 20000 }: LiveRefreshProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  useEffect(() => {
    const interval = window.setInterval(() => {
      startTransition(() => {
        router.refresh();
      });
    }, intervalMs);

    return () => window.clearInterval(interval);
  }, [intervalMs, router, startTransition]);

  return null;
}
