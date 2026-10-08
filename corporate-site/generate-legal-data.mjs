import { writeFile } from "node:fs/promises";
import { legalContent } from "./legal-content.mjs";
await writeFile(new URL("../frontend/src/data/legal-pages.json", import.meta.url), JSON.stringify(legalContent("sales"), null, 2) + "\n");
