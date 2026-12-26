import path from "node:path";
import { fileURLToPath } from "node:url";

// The server is bundled into artifacts/api-server/dist, three levels down.
const projectRoot = fileURLToPath(new URL("../../../", import.meta.url));

/** Relative paths start at the project folder, wherever the server is started. */
export const fromRoot = (file: string) => path.resolve(projectRoot, file);
