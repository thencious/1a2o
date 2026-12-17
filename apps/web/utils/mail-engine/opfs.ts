/** File-system cleanup must also work on login and error screens without initializing SQLite. */
export const MAIL_ENGINE_OPFS_DIRECTORY = ".mail-engine";

export async function wipeOpfsMailEngine() {
  if (
    typeof navigator === "undefined" ||
    !("storage" in navigator) ||
    !("getDirectory" in navigator.storage)
  ) {
    return;
  }
  let root: FileSystemDirectoryHandle;
  try {
    root = await navigator.storage.getDirectory();
  } catch {
    return;
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await root.removeEntry(MAIL_ENGINE_OPFS_DIRECTORY, { recursive: true });
      return;
    } catch (error) {
      if (isMissingOpfsEntry(error)) return;
      if (attempt === 7) return;
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}

function isMissingOpfsEntry(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "NotFoundError"
  );
}
