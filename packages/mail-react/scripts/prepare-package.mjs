import { prepareMailPackage } from "../../mail-core/scripts/prepare-mail-package.mjs";

await prepareMailPackage(new URL("../", import.meta.url), "src");
