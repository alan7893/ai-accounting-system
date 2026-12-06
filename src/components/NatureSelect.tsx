"use client";

import { natureKey } from "@/lib/nature";

type Props = {
  id: string;
  value: string;
  natures: string[];
  onChange: (value: string) => void;
};

export function NatureSelect({ id, value, natures, onChange }: Props) {
  const known = natures.some((label) => natureKey(label) === natureKey(value));
  const legacy = value.trim() !== "" && !known;

  return (
    <>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">未選擇</option>
        {legacy ? <option value={value}>{value}（不在清單）</option> : null}
        {natures.map((label) => (
          <option key={label} value={label}>
            {label}
          </option>
        ))}
      </select>
      {legacy ? (
        <p className="field-note">
          此性質不在設定清單。儲存其他欄位時會先保留它；要改的話，請改選清單中的項目，或到設定新增。
        </p>
      ) : (
        <p className="field-note">只可選擇設定裡的性質，不能在這裡自行輸入。</p>
      )}
    </>
  );
}
