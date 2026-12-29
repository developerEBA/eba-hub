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
    assert.match(html, /<input type="hidden" name="assignedReviewerId"/);
    assert.match(html, /data-approval-field="assignedReviewerId"/);
    assert.doesNotMatch(html, /<select/);
    assert.match(html, /Graphics/);
    assert.match(html, /Submit request/);
    assert.match(html, /Attach PDF or files/);
    const picker = html.match(/<input type="file"[^>]*>/)?.[0];
    assert.ok(picker);
    assert.match(picker, /name="files"/);
    assert.match(picker, /multiple=""/);
    assert.match(picker, /accept="[^"]*\.pdf/);
    assert.match(picker, /application\/pdf/);
    assert.ok(html.indexOf('name="files"') < html.indexOf('<summary>Add supporting link (optional)</summary>'));
  }
});


test("compact selectors require all three picks before submission and preserve the exact chosen values", () => {
  const { requiredApprovalChoice } = load("src/app/dashboard/approvals/compact-choice.tsx");
  const form = new FormData();
  assert.equal(requiredApprovalChoice(form).name, "department");
  form.set("department", "development");
  assert.equal(requiredApprovalChoice(form).name, "requestType");
  form.set("requestType", "other");
  assert.equal(requiredApprovalChoice(form).name, "assignedReviewerId");
  form.set("assignedReviewerId", "selected-reviewer");
  assert.equal(requiredApprovalChoice(form), null);
  for (const file of ["src/app/dashboard/approvals/hod-request-form.tsx", "src/app/dashboard/requests/request-form.tsx"]) {
    const source=read(file);
    assert.ok(source.indexOf("requiredApprovalChoice(form)") < source.indexOf("await fetch"));
  }
});
test("approval popups are centered, bounded, have independently scrolling bodies and native dialog close protection",()=>{
  const css=read("src/app/dashboard/approvals/department-approval-form.css");
  assert.match(css,/max-height:\s*min\(27rem, 72dvh\)/);
  assert.match(css,/\.eba-approval-choice__options[^}]*overflow-y:\s*auto/);
  assert.match(css,/\.eba-approval-request-footer[^}]*flex:\s*none/);
  const fields=read("src/app/dashboard/approvals/request-fields.tsx");
  assert.match(fields,/<CompactChoice name="department"/);
  assert.match(fields,/<CompactChoice name="requestType"/);
  assert.match(fields,/<CompactChoice name="assignedReviewerId"/);
  assert.doesNotMatch(fields,/<select/);
  assert.match(fields,/required=\{type === "leave"\}/);
  assert.match(fields,/<summary>Add supporting link \(optional\)<\/summary>/);
  assert.ok(fields.indexOf('name="files"') < fields.indexOf('<details'));
  const picker=read("src/app/dashboard/approvals/compact-choice.tsx");
  assert.match(picker,/showModal\(\)/);
  assert.match(picker,/onCancel=\{event => \{ event.stopPropagation\(\)/);
  assert.match(picker,/onClose=\{event => \{ event.stopPropagation\(\)/);
});
