"use client";

import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Synchronize server-rendered data after a successful Server Action.
 *
 * `revalidatePath()` only invalidates the server cache; it does not push new
 * props into already-mounted Client Components. Call this once, on success,
 * from mutation handlers that render server-provided data locally.
 */
export function useServerRefresh() {
  const router = useRouter();
  const [, startTransition] = useTransition();

  return useCallback(() => {
    startTransition(() => router.refresh());
  }, [router]);
}
