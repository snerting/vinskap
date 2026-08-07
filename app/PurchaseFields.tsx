"use client";

import { useId } from "react";
import { isPartialPurchasePrice, isValidPurchaseDate, isValidPurchasePrice, todayInputDate } from "@/lib/purchase";

export type PurchaseDetails = {
  purchaseDate: string;
  purchasePrice: string;
};

export function defaultPurchaseDetails(): PurchaseDetails {
  return { purchaseDate: todayInputDate(), purchasePrice: "" };
}

export function purchaseDetailsError(details: PurchaseDetails): string | null {
  if (!isValidPurchaseDate(details.purchaseDate)) return "Velg en gyldig kjøpsdato.";
  if (!isValidPurchasePrice(details.purchasePrice)) {
    return "Skriv en positiv pris med maks fem sifre og to desimaler, eller la prisfeltet stå tomt.";
  }
  return null;
}

type Props = PurchaseDetails & {
  onPurchaseDateChange: (value: string) => void;
  onPurchasePriceChange: (value: string) => void;
  error?: string | null;
  compact?: boolean;
};

export default function PurchaseFields({
  purchaseDate,
  purchasePrice,
  onPurchaseDateChange,
  onPurchasePriceChange,
  error,
  compact = false,
}: Props) {
  const dateId = useId();
  const priceId = useId();
  const errorId = useId();

  return (
    <fieldset className={`purchase-fields ${compact ? "purchase-fields--compact" : ""}`}>
      <legend>Kjøpsdetaljer</legend>
      <div className="purchase-fields__grid">
        <label htmlFor={dateId}>
          <span className="purchase-fields__label">Kjøpsdato</span>
          <input
            id={dateId}
            type="date"
            value={purchaseDate}
            onChange={(event) => onPurchaseDateChange(event.target.value)}
            required
            aria-invalid={Boolean(error && !isValidPurchaseDate(purchaseDate))}
            aria-describedby={error ? errorId : undefined}
          />
        </label>
        <label htmlFor={priceId}>
          <span className="purchase-fields__label">Pris per flaske (NOK) <small>Valgfritt</small></span>
          <span className="price-input">
            <input
              id={priceId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={8}
              value={purchasePrice}
              placeholder="F.eks. 299,90"
              onChange={(event) => {
                const next = event.target.value.trim();
                if (isPartialPurchasePrice(next)) onPurchasePriceChange(next);
              }}
              aria-invalid={Boolean(error && !isValidPurchasePrice(purchasePrice))}
              aria-describedby={error ? errorId : undefined}
            />
            <span aria-hidden="true">kr</span>
          </span>
        </label>
      </div>
      {error && <p className="purchase-fields__error" id={errorId} role="alert">{error}</p>}
    </fieldset>
  );
}
