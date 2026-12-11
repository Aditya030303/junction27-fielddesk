import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
copyFileSync(
  createRequire(import.meta.url).resolve("jsqr"),
  "public/decoder.js",
);
