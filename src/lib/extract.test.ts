import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExtractionPrompt, mapExtractionPayload } from "./extract";

const companies = [
  { id: 4, name: "星巴克咖啡（香港）", br_number: "12345678", tax_id: null },
];

test("the extract prompt offers only the current nature list and forbids new labels", () => {
  const prompt = buildExtractionPrompt({
    companies,
    natures: ["交通", "餐飲"],
    fileName: "receipt.jpg",
  });

  assert.match(prompt, /交通/);
  assert.match(prompt, /餐飲/);
  assert.match(prompt, /不可自創/);
  assert.doesNotMatch(prompt, /文具/);
  assert.match(prompt, /報銷日/);
  assert.match(prompt, /報銷日期/);
});

test("an empty nature list tells the model not to choose a nature", () => {
  const prompt = buildExtractionPrompt({
    companies,
    natures: [],
    fileName: "receipt.jpg",
  });
  assert.match(prompt, /尚無性質/);
  assert.match(prompt, /null/);
});

test("the extract prompt includes account codes and still forbids inventing a nature", () => {
  const prompt = buildExtractionPrompt({
    companies,
    natures: [
      { account_code: "6000-0011", label: "Transportation" },
      { account_code: "6000-0002", label: "Entertainment" },
    ],
    fileName: "receipt.jpg",
  });

  assert.match(prompt, /6000-0011 Transportation/);
  assert.match(prompt, /6000-0002 Entertainment/);
  assert.match(prompt, /不可自創/);
  assert.doesNotMatch(prompt, /6000-0019/);
  assert.doesNotMatch(prompt, /GCCDA/);
});

test("mapping keeps a listed account code and drops an unlisted one", () => {
  const listed = [{ account_code: "6000-0011", label: "Transportation" }];
  const matched = mapExtractionPayload(
    { nature: "6000-0011", nature_suggestion: "車費" },
    companies,
    listed,
  );
  assert.equal(matched.nature, "Transportation");
  assert.equal(matched.nature_suggestion, null);
  assert.equal(matched.nature_mismatch, false);

  const invented = mapExtractionPayload(
    { nature: "6000-0019 GCCDA C/A", nature_suggestion: "GCCDA C/A" },
    companies,
    listed,
  );
  assert.equal(invented.nature, null);
  assert.equal(invented.nature_mismatch, true);
  assert.equal(invented.nature_suggestion, "GCCDA C/A");
});

test("mapping keeps a listed nature and drops an invented one", () => {
  const matched = mapExtractionPayload(
    {
      company_name: "星巴克咖啡（香港）",
      matched_company_id: 4,
      amount: "88.5",
      currency: "hkd",
      document_date: "2026-03-01",
      invoice_number: "A1",
      vendor_name: "星巴克",
      description: "咖啡",
      nature: "餐飲",
      nature_suggestion: "午餐",
      raw_summary: "一杯咖啡",
    },
    companies,
    ["交通", "餐飲"],
  );
  assert.equal(matched.nature, "餐飲");
  assert.equal(matched.nature_suggestion, null);
  assert.equal(matched.nature_mismatch, false);
  assert.equal(matched.matched_company_id, 4);
  assert.equal(matched.amount, 88.5);
  assert.equal(matched.currency, "HKD");

  const invented = mapExtractionPayload(
    {
      nature: "計程車",
      nature_suggestion: "的士",
      matched_company_id: 99,
    },
    companies,
    ["交通", "餐飲"],
  );
  assert.equal(invented.nature, null);
  assert.equal(invented.nature_suggestion, "的士");
  assert.equal(invented.nature_mismatch, true);
  assert.equal(invented.matched_company_id, null);
  assert.equal(JSON.stringify(invented).includes("計程車"), false);
});
