/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
for (const ext of [".ts", ".tsx"]) require.extensions[ext] = (module, filename) => module._compile(
  ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText,
  filename,
);
function load(file) {
  const filename = path.join(root, file);
  delete require.cache[filename];
  const original = Module._load;
  try {
    Module._load = function (name, ...args) {
      if (name === "next/navigation") return { useRouter: () => ({ push() {}, refresh() {} }) };
      return original.call(this, name, ...args);
    };
    return require(filename);
  } finally { Module._load = original; }
}

test("Employee request route passes only serializable props to the shared Client dialog", () => {
  const page = read("src", "app", "dashboard", "requests", "page.tsx");
  assert.match(page, /<RequestSubmitDialog label="New request" mode="employee" departments=\{departments\} \/>/);
  assert.doesNotMatch(page, /RequestSubmitDialog[^\n]*\(close\)\s*=>/);
  assert.match(read("src", "app", "dashboard", "approvals", "page.tsx"), /mode="hod" departments=\{/);
});

test("Shared Client dialog actually server-renders Employee and HOD forms without a function child", () => {
  const { RequestSubmitDialog } = load("src/app/dashboard/approvals/request-submit-dialog.tsx");
  for (const mode of ["employee", "hod", "admin"]) {
    const html = renderToStaticMarkup(React.createElement(RequestSubmitDialog, {
      label: "New request", mode, departments: [{ id: "graphics", label: "Graphics" }],
    }));
    assert.match(html, /<dialog/);
    assert.match(html, /Approval type/);
    assert.match(html, /name="assignedReviewerId" required/);
    assert.match(html, /Graphics/);
    assert.match(html, /Submit request/);
  }
});
