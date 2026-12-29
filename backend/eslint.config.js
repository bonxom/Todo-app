import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import boundaries from "eslint-plugin-boundaries";
import path from "node:path";

export default defineConfig([
  globalIgnores([
    "dist",
    "node_modules",
    "coverage",
    ".vercel",
    // CommonJS helper consumed via settings["import/resolver"], not linted as TS source.
    "scripts/eslint-boundaries-resolver.cjs",
  ]),
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": [
        "error",
        { varsIgnorePattern: "^[A-Z_]", argsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^[A-Z_]", argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    files: ["src/**/*.ts"],
    plugins: { boundaries },
    settings: {
      "boundaries/include": ["src/**/*.ts"],
      "import/resolver": {
        // Custom resolver: NodeNext TS sources import with ".js" suffixes; the default
        // node resolver cannot map "../tasks/task.repository.js" to the on-disk .ts
        // file, and unresolved imports are silently skipped by eslint-plugin-boundaries.
        [path.resolve(
          import.meta.dirname,
          "scripts/eslint-boundaries-resolver.cjs",
        )]: {},
      },
      "boundaries/elements": [
        { type: "shared", pattern: "src/shared/**", mode: "full" },
        {
          type: "app",
          pattern: ["src/*.ts", "src/workers/**", "src/types/**"],
          mode: "full",
        },
        {
          type: "module-users",
          pattern: "src/modules/@(users)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-auth",
          pattern: "src/modules/@(auth)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer2",
          pattern: "src/modules/@(categories|projects)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-tasks",
          pattern: "src/modules/@(tasks)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer4",
          pattern:
            "src/modules/@(stats|notifications|attachments|skills|a2ui|integrations)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-usage",
          pattern: "src/modules/@(usage)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-platform",
          pattern: "src/modules/@(platform)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-monitoring",
          pattern: "src/modules/@(monitoring)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer5",
          pattern: "src/modules/@(chat)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-mcp",
          pattern: "src/modules/@(mcp)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-admin",
          pattern: "src/modules/@(admin)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-entitlements",
          pattern: "src/modules/@(entitlements)/**",
          mode: "full",
          capture: ["moduleName"],
        },
      ],
    },
    rules: {
      "boundaries/entry-point": [
        "error",
        {
          default: "disallow",
          rules: [
            { target: ["shared", "app"], allow: "**" },
            {
              target: [
                ["module-users", { moduleName: "${from.moduleName}" }],
                ["module-auth", { moduleName: "${from.moduleName}" }],
                ["module-layer2", { moduleName: "${from.moduleName}" }],
                ["module-tasks", { moduleName: "${from.moduleName}" }],
                ["module-layer4", { moduleName: "${from.moduleName}" }],
                ["module-usage", { moduleName: "${from.moduleName}" }],
                ["module-platform", { moduleName: "${from.moduleName}" }],
                ["module-monitoring", { moduleName: "${from.moduleName}" }],
                ["module-layer5", { moduleName: "${from.moduleName}" }],
                ["module-mcp", { moduleName: "${from.moduleName}" }],
                ["module-admin", { moduleName: "${from.moduleName}" }],
                ["module-entitlements", { moduleName: "${from.moduleName}" }],
              ],
              allow: "**",
            },
            {
              target: [
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                "module-usage",
                "module-platform",
                "module-monitoring",
                "module-layer5",
                "module-mcp",
                "module-admin",
                "module-entitlements",
              ],
              allow: "index.{ts,js}",
            },
          ],
        },
      ],
      "boundaries/element-types": [
        "error",
        {
          default: "disallow",
          rules: [
            { from: "shared", allow: ["shared"] },
            {
              from: "module-users",
              allow: ["shared", "module-users"],
            },
            {
              from: "module-auth",
              allow: ["shared", "module-users", "module-auth"],
            },
            {
              from: "module-layer2",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                ["module-layer2", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-tasks",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
              ],
            },
            {
              from: "module-layer4",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                ["module-layer4", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-usage",
              allow: [
                "shared",
                "module-users",
                ["module-usage", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-platform",
              allow: [
                "shared",
                "module-users",
                ["module-platform", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-monitoring",
              allow: [
                "shared",
                ["module-monitoring", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-layer5",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                ["module-layer5", { moduleName: "${from.moduleName}" }],
                "module-mcp",
              ],
            },
            {
              from: "module-mcp",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                ["module-mcp", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-admin",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-usage",
                "module-platform",
                "module-monitoring",
                ["module-layer4", { moduleName: "skills" }],
                ["module-layer4", { moduleName: "integrations" }],
                ["module-admin", { moduleName: "${from.moduleName}" }],
                "module-entitlements",
              ],
            },
            {
              from: "module-entitlements",
              allow: [
                "shared",
                "module-users",
                "module-usage",
                ["module-layer4", { moduleName: "attachments" }],
                ["module-entitlements", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "app",
              allow: [
                "shared",
                "app",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                "module-usage",
                "module-platform",
                "module-monitoring",
                "module-layer5",
                "module-mcp",
                "module-admin",
                "module-entitlements",
              ],
            },
          ],
        },
      ],
    },
  },
  // Module tests are integration harnesses that may exercise app/bootstrap and
  // cross-module fixtures; production module boundaries still apply to source.
  {
    files: ["src/modules/**/__tests__/**/*.ts"],
    rules: {
      "boundaries/entry-point": "off",
      "boundaries/element-types": "off",
    },
  },
  // Canonical skill paths intentionally reject control characters.
  {
    files: ["src/modules/skills/registry.ts"],
    rules: { "no-control-regex": "off" },
  },
]);
