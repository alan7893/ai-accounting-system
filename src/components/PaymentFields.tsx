"use client";

import {
  PAYMENT_SOURCE_LABELS,
  counterAccountsFor,
  type PaymentSource,
} from "@/lib/payment";

type TabsProps = {
  value: PaymentSource;
  onChange: (value: PaymentSource) => void;
};

export function PaymentSourceTabs({ value, onChange }: TabsProps) {
  return (
    <div className="pay-tabs" role="tablist" aria-label="支付方式">
      {(["bank", "director"] as const).map((source) => (
        <button
          key={source}
          type="button"
          role="tab"
          className="btn btn-secondary"
          aria-selected={value === source}
          onClick={() => onChange(source)}
        >
          {PAYMENT_SOURCE_LABELS[source]}
        </button>
      ))}
    </div>
  );
}

type FieldsProps = {
  source: PaymentSource;
  code: string;
  onSourceChange: (source: PaymentSource) => void;
  onCodeChange: (code: string) => void;
  idPrefix: string;
};

export function PaymentFields({ source, code, onSourceChange, onCodeChange, idPrefix }: FieldsProps) {
  const accounts = counterAccountsFor(source);
  const selected = accounts.some((account) => account.code === code) ? code : accounts[0].code;

  return (
    <div className="pay-block">
      <PaymentSourceTabs
        value={source}
        onChange={(next) => {
          onSourceChange(next);
          if (next !== source) onCodeChange(counterAccountsFor(next)[0].code);
        }}
      />
      <div className="field">
        <label htmlFor={`${idPrefix}-counter`}>支付帳戶</label>
        <select
          id={`${idPrefix}-counter`}
          value={selected}
          onChange={(event) => onCodeChange(event.target.value)}
        >
          {accounts.map((account) => (
            <option key={account.code} value={account.code}>
              {account.code} {account.name}
            </option>
          ))}
        </select>
        <p className="field-note">預設已選好。只在這筆不是預設帳戶時才更改。</p>
      </div>
    </div>
  );
}
