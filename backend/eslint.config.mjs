import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
    { ignores: ["dist", "eslint.config.mjs"] },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    {
        languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
        rules: {
            "@typescript-eslint/switch-exhaustiveness-check": "error",
            "@typescript-eslint/strict-boolean-expressions": ["error", { allowString: true, allowNullableString: true, allowNullableObject: true, allowNumber: false }],
            "@typescript-eslint/consistent-type-imports": "error",
            "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
            complexity: ["error", 10],
            "max-depth": ["error", 3],
            "no-nested-ternary": "error",
            eqeqeq: "error",
        },
    }
);
