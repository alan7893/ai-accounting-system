"use client";

import { formatNature, natureKey, naturesForCompany, type NatureChoice } from "@/lib/nature";

type Props = {
  id: string;
  value: string;
  natures: Array<string | NatureChoice>;
  /** Each company has its own account codes; only this company's list is offered. */
  companyId: number | string | null | undefined;
  onChange: (value: string) => void;
};

export function NatureSelect({ id, value, natures, companyId, onChange }: Props) {
  const companyNatures = naturesForCompany(natures, companyId);
  const choices = companyNatures.map((item) => (typeof item === "string" ? { label: item } : item));
  const noCompany = companyId == null || companyId === "";
  const known = choices.some((choice) => natureKey(choice.label) === natureKey(value));
  const legacy = value.trim() !== "" && !known;

  return (
    <>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">未選擇</option>
        {legacy ? <option value={value}>{value}（不在清單）</option> : null}
        {choices.map((choice) => (
          <option key={`${choice.account_code ?? ""}:${choice.label}`} value={choice.label}>
            {formatNature(choice)}
          </option>
        ))}
      </select>
      {legacy ? (
        <p className="field-note">
          此性質不在設定清單。儲存其他欄位時會先保留它；要改的話，請改選清單中的項目，或到設定新增。
        </p>
      ) : noCompany ? (
        <p className="field-note">請先選擇公司，再選該公司的性質。</p>
      ) : choices.length === 0 ? (
        <p className="field-note">此公司尚未設定科目編號。請到「設定」為這間公司加入性質。</p>
      ) : (
        <p className="field-note">只可選擇這間公司在設定裡的性質，清單顯示科目編號和名稱。</p>
      )}
    </>
  );
}
