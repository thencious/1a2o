import useSWRInfinite from "swr/infinite";

export function useNumberedPages<Page extends { totalPages: number }>(
  url: (page: number) => string,
) {
  const { data, error, isLoading, isValidating, mutate, setSize } =
    useSWRInfinite<Page>(
      (index, previous) => {
        if (previous && index >= previous.totalPages) return null;
        return url(index + 1);
      },
      { revalidateFirstPage: false },
    );
  const count = data?.length ?? 0;
  const more = count < (data?.at(-1)?.totalPages ?? 0);
  return {
    data,
    error,
    isLoading,
    mutate,
    preload: {
      next: more && count + 1,
      busy: isValidating,
      onLoad: () => setSize(count + 1),
    },
  };
}
