// Advance from the last committed page. SWR's requested size may already
// include a failed or in-flight request, and filtered pages can be empty.
export function pagePreload<
  Page,
  Cursor extends string | number | null | undefined | false,
>(
  pages: readonly Page[] | undefined,
  busy: boolean,
  setSize: (size: number) => unknown,
  cursor: (page: Page) => Cursor,
) {
  const last = pages?.at(-1);
  const next = last === undefined ? undefined : cursor(last);
  const repeated = pages?.some(
    (page, i) => i < pages.length - 1 && cursor(page) === next,
  );
  return {
    next: repeated ? undefined : next,
    busy,
    onLoad: () => setSize((pages?.length ?? 0) + 1),
  };
}
