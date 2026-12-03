// Bundles the card into the integration so it ships in the same release zip.
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const version = process.env.CARD_VERSION ?? "dev";

const options = {
  entryPoints: ["src/ha-reminders-card.ts"],
  outfile: "../custom_components/ha_reminders/frontend/ha-reminders-card.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  legalComments: "none",
  define: { __CARD_VERSION__: JSON.stringify(version) },
  logLevel: "info",
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
