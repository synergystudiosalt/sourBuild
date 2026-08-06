import { useSyncExternalStore } from "react";

/**
 * Subscribes to a CSS media query.
 *
 * useSyncExternalStore rather than useEffect + state, so the first render
 * already has the right answer and there is no layout flash on load.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false, // server/prerender default
  );
}

/** Phone-sized: the chat/workspace split collapses to one panel at a time. */
export function useIsNarrow(): boolean {
  return useMediaQuery("(max-width: 820px)");
}
