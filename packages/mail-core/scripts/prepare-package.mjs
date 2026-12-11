import { prepareMailPackage } from "./prepare-mail-package.mjs";

await prepareMailPackage(new URL("../", import.meta.url), ".");
